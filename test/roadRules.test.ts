import { describe, expect, it } from 'vitest';
import { Network, exitsByLane, laneInto, lanesFor, turnsOfLane, type NodeDefinition, type RoadDefinition } from '../src/core/town';
import { applyRoadRules } from '../tools/roadRules';

// A small crossroad. Source way 3 -> 0 -> 1 runs north, with a sign node on either side.
const place = ({ lat, lon }: { lat: number; lon: number }) => ({ x: lon, z: lat });
const points = [[0, 0], [0, -100], [100, 0], [0, 100], [-100, 0], [0, 8], [0, -8]];
type Tags = Record<string, string>;
const way = (nodes: number[], name: string, tags: Tags) => ({
  nodes, tags: { name, ...tags }, geometry: nodes.map(i => ({ lon: points[i][0], lat: points[i][1] })),
});
function crossroad({ north = {}, east = {}, signs = {}, centre = {}, noLeft = false }: {
  north?: Tags; east?: Tags; signs?: Record<number, Tags>; centre?: Partial<NodeDefinition>; noLeft?: boolean;
} = {}) {
  const defs: NodeDefinition[] = points.slice(0, 5).map(([x, z]) => ({ x, z, control: 'right' }));
  Object.assign(defs[0], centre);
  const roads: RoadDefinition[] = [1, 2, 3, 4].map(from => ({ from, to: 0, name: from % 2 ? 'Nord' : 'Ost', lanes: 2, limit: 50 }));
  const net = new Network(defs, roads);
  const restrictions: [number, number][] = noLeft ? [[net.roads[2].links[0].id, net.roads[3].links[1].id]] : [];
  const ways = [way([3, 5, 0, 6, 1], 'Nord', north), way([4, 0, 2], 'Ost', east)];
  const markers = Object.entries(signs).map(([id, tags]) => ({ id: Number(id), tags }));
  applyRoadRules(ways, markers, place, new Network(defs, roads, restrictions), defs);
  const network = new Network(defs, roads, restrictions);
  return network.roads.map(road => road.links[0]);
}

describe('matching OpenStreetMap rules to approaches', () => {
  it('keeps STOP and give way on their own incoming roads and replaces an incorrect road rank', () => {
    const links = crossroad({
      signs: { 5: { highway: 'stop', direction: 'forward' }, 6: { highway: 'give_way', direction: 'backward' } },
      centre: { control: 'signs', priority: [1, 3], minor: 'yield' },
    });
    expect(links.map(l => l.arrival.control)).toEqual(['yield', 'priority', 'stop', 'priority']);
  });

  it('ignores a sign facing out, a sign off the road and a sign at the junction itself', () => {
    const links = crossroad({ signs: { 5: { highway: 'stop', direction: 'backward' }, 0: { highway: 'stop' }, 7: { highway: 'give_way' } } });
    expect(links.every(l => l.arrival.control === 'right')).toBe(true);
  });

  it('does not guess which junction an undirected sign between close intersections belongs to', () => {
    const defs: NodeDefinition[] = [[0, 0], [0, -40], [0, 100], [100, 0], [0, -140], [100, -40]]
      .map(([x, z]) => ({ x, z, control: 'right' }));
    const roads = [[0, 1], [2, 0], [3, 0], [4, 1], [5, 1]].map(([from, to]) => ({ from, to, limit: 30, name: 'Nord' }));
    const source = (nodes: number[]) => ({
      nodes, tags: { name: 'Nord' },
      geometry: nodes.map(id => id === 6 ? { lat: -20, lon: 0 } : { lat: defs[id].z, lon: defs[id].x }),
    });
    const ways = [source([2, 0, 6, 1, 4]), source([3, 0]), source([5, 1])];
    const net = new Network(defs, roads);
    applyRoadRules(ways, [{ id: 6, tags: { highway: 'stop' } }], place, net, defs);
    expect(defs.every(d => d.control === 'right')).toBe(true);
    applyRoadRules(ways, [{ id: 6, tags: { highway: 'stop', direction: 'forward' } }], place, net, defs);
    expect(defs[1].stops).toEqual([0]);
    expect(defs[0].control).toBe('right');
  });

  it('ignores restricted and conditional lane arrangements', () => {
    for (const extra of ['access:lanes:forward', 'turn:lanes:forward:conditional', 'oneway:conditional']) {
      const [, , north] = crossroad({ north: { 'turn:lanes:forward': 'left|through;right', [extra]: 'yes' } });
      expect(north.arrival.turnLanes).toBeUndefined();
    }
  });

  it('uses the direction of a reversed one-way street and leaves a working signal in charge', () => {
    const settings = { north: { oneway: '-1' }, signs: { 5: { highway: 'stop' }, 6: { traffic_sign: 'DE:206' } } };
    expect(crossroad(settings).map(l => l.arrival.control)).toEqual(['stop', 'priority', 'yield', 'priority']);
    expect(crossroad({ ...settings, centre: { control: 'light', first: [1, 3] } }).every(l => l.arrival.control === 'light')).toBe(true);
  });

  it('gives a mapped priority road precedence over the rank estimate', () => {
    const links = crossroad({ east: { priority_road: 'designated' }, centre: { control: 'signs', priority: [1, 3], minor: 'yield' } });
    expect(links.map(l => l.arrival.control)).toEqual(['yield', 'priority', 'yield', 'priority']);
  });

  it('uses left-to-right travel order in both directions, including shared lanes', () => {
    const [south, , north] = crossroad({ north: { 'turn:lanes:forward': 'left|through;right', 'turn:lanes:backward': 'left;through|right' } });
    expect(turnsOfLane(north, 0)).toEqual(['straight', 'right']);
    expect(turnsOfLane(north, 1)).toEqual(['left']);
    expect(turnsOfLane(south, 0)).toEqual(['right']);
    expect(turnsOfLane(south, 1)).toEqual(['left', 'straight']);
    expect(lanesFor(north, south.road.links[1])).toEqual([0]);
  });

  it('keeps two parallel turning lanes separate', () => {
    const [, , north, west] = crossroad({ north: { 'turn:lanes:forward': 'left|left;through;right' } });
    const left = west.road.links[1];
    expect(lanesFor(north, left)).toEqual([0, 1]);
    expect(laneInto(north, 0, left)).toBe(0);
    expect(laneInto(north, 1, left)).toBe(1);
  });

  it('falls back as a unit for missing lanes, omitted exits, unsupported values or prohibited turns', () => {
    for (const raw of ['through', 'left|right', 'left|none', 'left|through|right', 'left|through;reverse']) {
      const [, , north] = crossroad({ north: { 'turn:lanes:forward': raw } });
      expect(north.arrival.turnLanes).toBeUndefined();
      expect(turnsOfLane(north, 1)).toEqual(['left', 'straight']);
    }
    const [, , north, west] = crossroad({ north: { 'turn:lanes:forward': 'left|through;right' }, noLeft: true });
    expect(north.arrival.turnLanes).toBeUndefined();
    expect(exitsByLane(north).flat().includes(west.road.links[1])).toBe(false);
  });
});

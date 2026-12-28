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

  it('uses a STOP for all approaches only where its direction is known, and never for the other streets', () => {
    const all = { highway: 'stop', stop: 'all' };
    expect(crossroad({ signs: { 5: { ...all, direction: 'forward' } } }).map(l => l.arrival.control)).toEqual(['yield', 'priority', 'stop', 'priority']);
    expect(crossroad({ signs: { 5: all } }).every(l => l.arrival.control === 'right')).toBe(true);
  });

  it('reads a STOP for both directions as one sign for each near junction', () => {
    const both = { highway: 'stop', direction: 'both' };
    expect(crossroad({ signs: { 5: both } }).map(l => l.arrival.control)).toEqual(['yield', 'priority', 'stop', 'priority']);
    // Between two junctions 40 m apart, each of them gets its own.
    const defs: NodeDefinition[] = [[0, 0], [0, -40], [0, 100], [100, 0], [0, -140], [100, -40]].map(([x, z]) => ({ x, z, control: 'right' }));
    const roads = [[0, 1], [2, 0], [3, 0], [4, 1], [5, 1]].map(([from, to]) => ({ from, to, limit: 30, name: 'Nord' }));
    const source = (nodes: number[]) => ({ nodes, tags: { name: 'Nord' }, geometry: nodes.map(id => id === 6 ? { lat: -20, lon: 0 } : { lat: defs[id].z, lon: defs[id].x }) });
    applyRoadRules([source([2, 0, 6, 1, 4]), source([3, 0]), source([5, 1])], [{ id: 6, tags: both }], place, new Network(defs, roads), defs);
    expect(defs[1].stops).toEqual([0]);
    expect(defs[0].stops).toEqual([1]);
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

  it('leaves out real lanes between the outer ones when no direction is lost', () => {
    for (const raw of ['left|through|through;right', 'left|left|through;right', 'left|left;through|through|through;right']) {
      const [, , north] = crossroad({ north: { 'turn:lanes:forward': raw } });
      expect(north.arrival.turnLanes, raw).toEqual([['straight', 'right'], ['left']]);
    }
    expect(crossroad({ north: { 'turn:lanes:forward': 'left|through|through|right' } })[2].arrival.turnLanes).toBeUndefined();
  });

  it('understands slight turns by their order, and lanes without an arrow as straight on', () => {
    const lanes = (raw: string, noLeft = false) => crossroad({ north: { 'turn:lanes:forward': raw }, noLeft })[2].arrival.turnLanes;
    expect(lanes('slight_left|through;slight_right')).toEqual([['straight', 'right'], ['left']]);
    expect(lanes('left|none;right')).toEqual([['straight', 'right'], ['left']]);
    expect(lanes('|slight_right', true)).toEqual([['right'], ['straight']]);
    // One direction less than there are streets, a U-turn, a lane that ends, and no arrows at all
    for (const raw of ['slight_left|through', 'reverse|through;right', 'left|merge_to_left', '|', 'none|none']) expect(lanes(raw), raw).toBeUndefined();
  });

  it('leaves out lanes that are only for buses or bicycles', () => {
    const lanes = (extra: Tags) => crossroad({ north: { 'turn:lanes:forward': 'left|through;right|through', ...extra } })[2].arrival.turnLanes;
    expect(lanes({ 'access:lanes:forward': 'yes|yes|no' })).toEqual([['straight', 'right'], ['left']]);
    expect(lanes({ 'bus:lanes:forward': '||designated' })).toEqual([['straight', 'right'], ['left']]);
    expect(lanes({ 'access:lanes:forward': 'yes|no' })).toBeUndefined();
    expect(lanes({ 'access:lanes': 'yes|yes|no' })).toBeUndefined();
  });

  it('does not give a sign between the two sides of an avenue to the way into the junction', () => {
    const rule = (first: string) => {
      const defs: NodeDefinition[] = [[0, 0], [0, -100], [100, 0], [0, 100], [-100, 0]].map(([x, z]) => ({ x, z, control: 'right' }));
      const net = new Network(defs, [1, 2, 3, 4].map(from => ({ from, to: 0, name: from % 2 ? 'Nord' : 'Ost', limit: 50 })));
      const line = (ids: number[], name: string, geometry: number[][]) => ({ nodes: ids, tags: { name }, geometry: geometry.map(([lon, lat]) => ({ lon, lat })) });
      const ways = [
        line([3, 10, 11, 12, 1], 'Nord', [[0, 100], [0, 8], [0, -3], [0, -8], [0, -100]]),
        line([20, 10, 21], first, [[-100, 8], [0, 8], [100, 8]]), line([22, 12, 23], 'Ost', [[-100, -8], [0, -8], [100, -8]]),
      ];
      const { counts, missed } = applyRoadRules(ways, [{ id: 11, tags: { highway: 'stop', direction: 'forward' } }], place, net, defs);
      return { stops: defs[0].stops, count: counts.stop, missed: missed.stop };
    };
    expect(rule('Ost')).toEqual({ stops: undefined, count: 0, missed: { 'inside a larger junction': 1 } });
    // Whoever passes a small street just before the sign still comes to it.
    expect(rule('Gasse')).toEqual({ stops: [3], count: 1, missed: {} });
  });

  it('follows a street into its next way, and to a junction that was moved when both names fit', () => {
    const defs: NodeDefinition[] = [[0, -20], [0, -120], [100, -20], [40, 100], [-100, -20]].map(([x, z]) => ({ x, z, control: 'right' }));
    const net = new Network(defs, [1, 2, 3, 4].map(from => ({ from, to: 0, name: from === 3 ? 'Süd' : from === 1 ? 'Nord' : 'Ost', limit: 50 })));
    const line = (ids: number[], name: string, geometry: number[][]) => ({ nodes: ids, tags: { name }, geometry: geometry.map(([lon, lat]) => ({ lon, lat })) });
    const ways = [
      line([3, 10, 11], 'Süd', [[0, 100], [0, 14], [0, 9]]), line([11, 0], 'Süd', [[0, 9], [0, 0]]),
      line([4, 0, 2], 'Ost', [[-100, 0], [0, 0], [100, 0]]),
    ];
    const sign = [{ id: 10, tags: { highway: 'stop', direction: 'forward' } }];
    expect(applyRoadRules(ways, sign, place, net, defs).counts.stop).toBe(1);
    expect(defs[0].stops).toEqual([3]);
    // Without the other street, it could be any junction.
    ways[2].tags.name = 'West';
    expect(applyRoadRules(ways, sign, place, net, defs).missed.stop).toEqual({ 'junction not in the game': 1 });
  });
});

import { describe, expect, it } from 'vitest';
import { endsZone, exitsOf, isAllowed, LIMIT_SIGN, limitSigns, Network, type LimitSection, type Link, type NodeDefinition, type RoadDefinition } from '../src/core/town';
import { applySpeedLimits, limitOf, withoutShort } from '../tools/speedLimits';
import { frankfurt } from './helpers/city';

const place = ({ lat, lon }: { lat: number; lon: number }) => ({ x: lon, z: lat });
const way = (points: number[][], tags: Record<string, string>) => ({ tags: { highway: 'residential', name: 'A', ...tags }, geometry: points.map(([lon, lat]) => ({ lon, lat })) });

describe('limits in the source', () => {
  it('knows zones, implied limits and both directions', () => {
    expect(limitOf({ maxspeed: '30', 'source:maxspeed': 'DE:zone30' })).toEqual({ limit: 30, zone: true });
    expect(limitOf({ maxspeed: '30', 'maxspeed:type': 'DE:zone:30' })).toEqual({ limit: 30, zone: true });
    expect(limitOf({ maxspeed: '20', 'zone:maxspeed': 'DE:20' })).toEqual({ limit: 20, zone: true });
    expect(limitOf({ highway: 'residential', 'source:maxspeed': 'DE:zone30' })).toEqual({ limit: 30, zone: true });
    // "DE:30" is only the law of a sign, and another number contradicts the zone.
    expect(limitOf({ maxspeed: '30', 'source:maxspeed': 'DE:30' }).zone).toBe(false);
    expect(limitOf({ maxspeed: '50', 'source:maxspeed': 'DE:zone30' })).toEqual({ limit: 50, zone: false });
    expect(limitOf({ highway: 'residential' }).limit).toBe(30);
    expect(limitOf({ highway: 'residential', 'source:maxspeed': 'DE:urban' }).limit).toBe(50);
    expect(limitOf({ highway: 'tertiary', 'zone:traffic': 'DE:rural' }).limit).toBe(100);
    const both = { maxspeed: '50', 'maxspeed:backward': '30' };
    expect([limitOf(both, 'forward').limit, limitOf(both, 'backward').limit]).toEqual([50, 30]);
    expect(limitOf({ maxspeed: '50', 'maxspeed:conditional': '30 @ (22:00-06:00)' }).limit).toBe(50);
  });

  it('gives short stretches to their longer neighbour', () => {
    expect(withoutShort([[0, 50], [200, 30], [230, 50]], 400)).toEqual([[0, 50]]);
    expect(withoutShort([[0, 30, 1], [40, 50]], 400)).toEqual([[0, 50]]);
    expect(withoutShort([[0, 30, 1], [140, 50]], 400)).toEqual([[0, 30, 1], [140, 50]]);
  });

  it('keeps a change on the way, and lets the longer part of a joined street decide otherwise', () => {
    const nodes: NodeDefinition[] = [{ x: 0, z: 0, control: 'right' }, { x: 400, z: 0, control: 'right' }];
    const roads: RoadDefinition[] = [{ from: 0, to: 1, name: 'A', limit: 30 }];
    const network = new Network(nodes, roads);
    const long = [way([[0, 0], [150, 0]], { maxspeed: '30', 'source:maxspeed': 'DE:zone30' }), way([[150, 0], [400, 0]], { maxspeed: '50' })];
    applySpeedLimits(long, place, network, roads);
    expect(roads[0]).toMatchObject({ limit: 50, limits: [[[0, 30, 1], [150, 50]], [[0, 50], [250, 30, 1]]] });
    roads[0] = { from: 0, to: 1, name: 'A', limit: 30 };
    applySpeedLimits([way([[0, 0], [40, 0]], { maxspeed: '30' }), way([[40, 0], [400, 0]], { maxspeed: '50' })], place, network, roads);
    expect(roads[0]).toEqual({ from: 0, to: 1, name: 'A', limit: 50 });
    // A parallel street with another name says nothing.
    applySpeedLimits([way([[0, 8], [400, 8]], { name: 'B', maxspeed: '70' })], place, network, roads);
    expect(roads[0].limit).toBe(50);
  });
});

/** A cross: a main street from west to east, and a side street from south to north */
function cross(main: Partial<RoadDefinition>, side: Partial<RoadDefinition>, north = side) {
  const nodes: NodeDefinition[] = [[0, 0], [-200, 0], [200, 0], [0, 200], [0, -200]].map(([x, z]) => ({ x, z, control: 'right' }));
  const network = new Network(nodes, [
    { from: 1, to: 0, limit: 50, ...main }, { from: 0, to: 2, limit: 50, ...main }, { from: 3, to: 0, limit: 30, plain: true, ...side }, { from: 0, to: 4, limit: 30, plain: true, ...north },
  ]);
  return { network, west: network.links[0], east: network.links[2], south: network.links[4], out: network.links[5], north: network.links[6] };
}
const kinds = (link: Link) => limitSigns(link).map((s) => `${s.kind}${s.limit}`);

describe('signs for limits', () => {
  it('begins and ends a zone at its edge', () => {
    const { south, out, north, east, west } = cross({}, { zone: true });
    expect(kinds(out)).toEqual(['zone30']);
    expect(kinds(north)).toEqual(['zone30']);
    expect(kinds(south)).toEqual(['zoneEnd30']);
    expect(kinds(east)).toEqual([]);
    expect(kinds(west)).toEqual([]);
  });

  it('has round signs where the data knows no zone', () => {
    const { south, out, east } = cross({}, {});
    expect(kinds(out)).toEqual(['limit30']);
    expect(kinds(east)).toEqual(['limit50']);
    expect(kinds(south)).toEqual([]);
  });

  it('has no signs inside of a zone', () => {
    const { south, out, east } = cross({ limit: 30, zone: true }, { zone: true });
    expect([south, out, east].flatMap(kinds)).toEqual([]);
  });

  it('changes the limit exactly at the sign, for each direction', () => {
    const sections: readonly [LimitSection[], LimitSection[]] = [[[0, 50], [100, 30]], [[0, 50]]];
    const { network, east, south } = cross({ limits: sections }, { zone: true });
    expect(limitSigns(east).map((s) => [s.kind, s.limit, s.along])).toEqual([['limit', 50, 14], ['limit', 30, 100]]);
    expect([99, 101].map((s) => network.limitAt(east.path.beside(s, 2)))).toEqual([50, 30]);
    expect([99, 101].map((s) => network.limitAt({ ...east.path.beside(s, -2), heading: -Math.PI / 2 }))).toEqual([50, 50]);
    // Into the zone and out of it
    const start = south.to.reach + LIMIT_SIGN;
    const into = south.road.links[1];
    expect([start - 0.5, start + 0.5].map((s) => network.limitAt(into.path.beside(s, 2)))).toEqual([50, 30]);
    const end = south.path.length - start;
    expect([end - 0.5, end + 0.5].map((s) => network.limitAt(south.path.beside(s, 2)))).toEqual([30, 50]);
  });
});

it('always tells the driver the limit in the whole city', () => {
  const { network } = frankfurt();
  /** The limit that somebody knows who has seen these signs */
  const read = (known: number, link: Link, until: (along: number) => boolean) =>
    limitSigns(link).filter((s) => until(s.along)).reduce((_, s) => (s.kind === 'zoneEnd' ? 50 : s.limit), known);
  let count = 0;
  for (const link of network.links) {
    if (!isAllowed(link)) continue;
    link.limits.slice(1).forEach(([from, limit], k) =>
      expect(read(link.limits[k][1], link, (along) => along >= from && along < from + 7), `${link.road.name} ${link.id}`).toBe(limit));
    const last = link.limits[link.limits.length - 1][1];
    const end = endsZone(link) ? 50 : last;
    for (const exit of exitsOf(link)) {
      const place = exit.path.beside(exit.from.reach + 12, exit.lanes[0]);
      // On a short road, the end of its zone may follow at once.
      const before = endsZone(exit) ? exit.path.length - exit.to.reach - LIMIT_SIGN : Infinity;
      const known = read(end, exit, (along) => along <= exit.from.reach + 11.1 && along < before);
      expect(known, `${link.road.name} to ${exit.road.name} at ${exit.from.x}, ${exit.from.z}`).toBe(exit.limits[0][1]);
      if (exit.path.length - exit.to.reach > exit.from.reach + 20 && network.roadsNear(place, 1).size === 1) expect(network.limitAt(place), exit.road.name).toBe(known);
      count++;
    }
  }
  expect(count).toBeGreaterThan(10000);
});

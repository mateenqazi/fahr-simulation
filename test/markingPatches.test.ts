import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exitsByLane, Path, type CityFiles } from '../src/core/town';
import { createCity } from '../src/core/town';
import { flawsOf, markingPatches, PATCH_VERSION, withMarkingPatches, type MarkingPatch } from '../src/core/town/markingPatches';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const streets: CityFiles['streets'] = read('streets');
const seen = { source: 'Made up for this test', sourceDate: '2026-12-29', reviewer: 'Test', note: 'Test' };
const file = (...corrections: MarkingPatch[]) => ({ version: PATCH_VERSION, corrections });
const pathOf = (r: (typeof streets.roads)[number]) => new Path([streets.junctions[r.from], ...(r.via ?? []), streets.junctions[r.to]]);

/** A real approach with mapped arrows on two lanes, whose road has a name */
const approach = (() => {
  for (const [node, junction] of streets.junctions.entries()) {
    for (const [before, was] of Object.entries(junction.turnLanes ?? {})) {
      const id = streets.roads.findIndex((r) => r.to === node && r.from === +before && r.name && r.lanes === 2);
      if (id < 0) continue;
      const way = pathOf(streets.roads[id]);
      if (way.length < 30) continue;
      return { id, node, before: +before, was, street: streets.roads[id].name!, at: way.pose(way.length - 15), heading: way.pose(way.length).heading };
    }
  }
  throw new Error('no approach with arrows');
})();
const arrows = (more: object = {}): MarkingPatch => ({ ...seen, id: 'a', kind: 'arrows', street: approach.street, at: approach.at, heading: approach.heading, was: approach.was, now: null, ...more }) as MarkingPatch;

describe('corrections of street markings', () => {
  it('in the project all fit to the present map', () => {
    expect(markingPatches.version).toBe(PATCH_VERSION);
    expect(withMarkingPatches(streets).stale).toEqual([]);
    for (const patch of markingPatches.corrections) expect(flawsOf(patch)).toEqual([]);
  });

  it('change the arrows of this approach only, and not the file itself', () => {
    const before = JSON.stringify(streets.junctions[approach.node]);
    const { streets: changed, stale } = withMarkingPatches(streets, file(arrows()));
    expect(stale).toEqual([]);
    expect(changed.junctions[approach.node].turnLanes![approach.before]).toBeUndefined();
    expect(JSON.stringify(streets.junctions[approach.node])).toBe(before);
    expect(changed.junctions.filter((j, n) => j !== streets.junctions[n]).length).toBe(1);
    const files = { streets: changed, land: [], square: async () => ({ blocks: [], trees: [] }) } as unknown as CityFiles;
    const link = createCity(files, 'Innenstadt').network.roads[approach.id].links[0];
    expect(link.arrival.turnLanes).toBeUndefined();
    expect(exitsByLane(link).length).toBe(2);
  });

  it('add and remove a zebra crossing', () => {
    const [crossing] = streets.crossings.filter((c) => streets.roads[c.road].name && streets.crossings.filter((o) => o.road === c.road).length === 1);
    const road = streets.roads[crossing.road];
    const zebra = { ...seen, id: 'z', kind: 'zebra' as const, street: road.name!, at: pathOf(road).pose(crossing.along) };
    const gone = withMarkingPatches(streets, file({ ...zebra, was: true, now: false }));
    expect(gone.stale).toEqual([]);
    expect(gone.streets.crossings.length).toBe(streets.crossings.length - 1);
    const back = withMarkingPatches(gone.streets, file({ ...zebra, was: false, now: true }));
    expect(back.stale).toEqual([]);
    expect(back.streets.crossings.at(-1)!.road).toBe(crossing.road);
    expect(back.streets.crossings.at(-1)!.along).toBeCloseTo(crossing.along, 0);
  });

  it('are left out when the map has changed, and never move to another street', () => {
    const { x, z } = approach.at;
    const cases: [string, MarkingPatch][] = [
      ['other arrows', arrows({ was: [['left'], ['left']] })],
      ['any more', arrows({ at: { x: x + 300, z: z + 300 } })],
      ['any more', arrows({ street: 'Gibt es nicht' })],
      ['any more', arrows({ heading: approach.heading + Math.PI / 2 })],
      ['number of lanes', arrows({ now: [['straight']] })],
      ['reviewer is missing', arrows({ reviewer: '' })],
      ['sourceDate', arrows({ sourceDate: 'last summer' })],
      ['changes nothing', arrows({ now: approach.was })],
    ];
    for (const [why, patch] of cases) {
      const { streets: after, stale } = withMarkingPatches(streets, file(patch));
      expect(stale.length, why).toBe(1);
      expect(stale[0].why).toContain(why);
      expect(after.junctions).toEqual(streets.junctions);
      expect(after.crossings).toEqual(streets.crossings);
    }
    expect(withMarkingPatches(streets, { version: 99, corrections: [arrows()] }).stale.length).toBe(1);
    expect(withMarkingPatches(streets, file(arrows(), arrows())).stale[0].why).toContain('twice');
  });
});

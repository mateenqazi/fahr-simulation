import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { skippedTramStop, tramLinks, tramStop } from '../src/core/hazards/tram';
import type { Link, Town } from '../src/core/town';
import { platformsBeside, sideAtTrack } from '../src/core/transit/boarding';
import { nearby } from '../src/app/training/topics';
import { frankfurt, fullFrankfurt } from './helpers/city';

let town: Town;
let served: Link[];
beforeAll(() => {
  town = fullFrankfurt();
  served = [...tramLinks(town)].filter((l) => tramStop(l));
});
const back = (link: Link) => link.road.links.find((l) => l !== link)!;

describe('the side on which people board a tram', () => {
  it('has a platform on the right wherever one is mapped', () => {
    expect(served.length).toBeGreaterThan(100);
    for (const link of served) {
      const { along, side } = tramStop(link)!;
      const right = platformsBeside(town, link, along).some((p) => p.right > link.lanes[link.lanes.length - 1]);
      if (side!.evidence === 'platform') expect(right, `${link.id}`).toBe(true);
      // Next to the kerb there is no lane between the tram and the pavement.
      expect(side!.boarding === 'pavement', `${link.id}`).toBe(link.lanes.length === 1);
    }
  });

  it('leaves out the stop of the other direction', () => {
    const wrong = [...tramLinks(town)].filter((l) => skippedTramStop(l)?.why === 'otherSide');
    expect(wrong.length).toBeGreaterThan(40);
    for (const link of wrong) expect(tramStop(link)).toBeUndefined();
    // On Münchener Straße, the platform Weserstraße lies on one side only.
    const pair = wrong.find((l) => l.road.name === 'Münchener Straße')!;
    expect(tramStop(back(pair))).toMatchObject({ name: 'Weserstraße/Münchener Straße', side: { boarding: 'pavement', evidence: 'platform' } });
  });

  it('knows islands in the road, where cars pass on the right of the platform', () => {
    const island = served.find((l) => l.road.name === 'Am Hauptbahnhof')!;
    expect(tramStop(island)!.side).toEqual({ boarding: 'island', evidence: 'platform' });
  });

  it('says the opposite for the opposite direction', () => {
    const link = served.find((l) => tramStop(l)!.side!.evidence === 'platform' && skippedTramStop(back(l))?.why === 'otherSide')!;
    const { along, name } = tramStop(link)!;
    expect(sideAtTrack(town, link, along, name)).not.toBeNull();
    expect(sideAtTrack(town, back(link), link.path.length - along, name)).toBeNull();
  });

  it('claims nothing without a map of the platforms', () => {
    const plain = frankfurt('Bornheim');
    const stops = [...tramLinks(plain)].flatMap((l) => tramStop(l) ?? []);
    expect(stops.length).toBeGreaterThan(served.length);
    for (const stop of stops) expect(stop.side).toBeUndefined();
  });

  it('offers practice only at a stop where people come close to cars', () => {
    const session = nearby(town, 'tram')!;
    const { link } = town.network.linkOf(session.start!, session.start!.heading);
    expect(['pavement', 'carriageway']).toContain(tramStop(link)!.side!.boarding);
  });
});

it('publishes the same stops that the game uses', () => {
  const report = JSON.parse(readFileSync('docs/inventory/transit-stops.json', 'utf8'));
  expect(report.tramStops.map((s: { link: number }) => s.link).sort((a: number, b: number) => a - b)).toEqual(served.map((l) => l.id).sort((a, b) => a - b));
  expect(report.bus.places).toBe(report.busStops.length);
  const states = Object.values(report.bus.poleStates as Record<string, number>).reduce((a, b) => a + b, 0);
  expect(states).toBe(report.bus.poles);
});

import { expect, it } from 'vitest';
import { frankfurt } from './helpers/city';
import { markets } from '../src/core/town/transport.json';
import { stallSite } from '../src/render/town/markets';
import { tramLinks, tramExit, tramStop } from '../src/core/hazards/tram';
import { Hazards } from '../src/core/hazards';
import { Traffic, TrafficCar } from '../src/core/traffic';
import { seeded } from '../src/core/random';

const city = frankfurt('Bornheim');

it('preserves the 26 fitted Frankfurt roundabouts and their central islands', () => {
  const circles = city.network.nodes.filter(node => node.round);
  expect(circles).toHaveLength(26);
  for (const node of circles) {
    expect(node.arms.length).toBeGreaterThanOrEqual(3);
    expect(city.network.onRoad(node)).toBe(false);
  }
});

it('keeps market stalls off the carriageway and within 12 metres of a mapped market', async () => {
  let placed = 0;
  for (const centre of markets) {
    await city.loadAround(centre, 450);
    const site = stallSite(city, centre);
    if (!site) continue;
    expect(city.hitsBuilding(site)).toBe(false);
    expect(city.network.onRoad(site)).toBe(false);
    expect(Math.hypot(site.x-centre.x,site.z-centre.z)).toBeLessThan(12.001);
    placed++;
  }
  expect(placed).toBeGreaterThan(5);
});

it('runs trams on mapped corridors without temporary lane obstructions', () => {
  const lines = [...tramLinks(city)];
  const hazards = new Hazards(city, 42, { hazards: true, density: 'normal' });
  for (const link of lines) expect(hazards.obstructions.on(link.road)).toHaveLength(0);
  const link = lines.find(l => tramExit(l) && l.path.length > 120)!;
  const start = { ...link.path.pose(20), speed: 0, steer: 0, reverse: false };
  const traffic = new Traffic(seeded(42), start, 1, 0, city, hazards);
  const tram = traffic.cars.find(c => c.model === 'tram')!;
  expect(tram).toBeDefined();
  const { x, z } = tram;
  for (let i=0; i<300; i++) traffic.update(1/30, i/30, { car: start, signal: 0 });
  expect(lines.includes(tram.here.link)).toBe(true);
  expect(Math.hypot(tram.x-x,tram.z-z)).toBeGreaterThan(1);
});

it('brakes at a named stop, dwells and departs on the same rails', () => {
  const link = [...tramLinks(city)].find(l => {
    const stop = tramStop(l);
    return stop && stop.along > l.from.reach + 40 && stop.along < l.path.length - l.to.reach - 45 && l.lanes.length === 1;
  })!;
  const stop = tramStop(link)!;
  const tram = new TrafficCar('tram', city.network, link, stop.along - link.from.reach - 30, .9, seeded(12));
  let dwell = 0;
  for (let i=0; i<900; i++) {
    tram.update(1/30, [], () => 'go', Infinity, false);
    if (tram.speed < .01 && Math.abs(link.path.project(tram).along - stop.along) < 2) dwell++;
    if (dwell && tram.speed > 1) break;
  }
  expect(dwell).toBeGreaterThan(8*30);
  expect(tram.speed).toBeGreaterThan(1);
});

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createCity } from '../src/core/town';
import { addMappedWays } from '../src/render/town/mappedWays';
import { drawTown } from '../src/render/mapDrawing';

const read = (file: string) => JSON.parse(readFileSync('public/maps/frankfurt/' + file + '.json', 'utf8'));
const details = read('details');
const city = createCity({ streets: read('streets'), land: read('land'), places: read('places'), details, square: async key => read(key) }, 'Westend Süd');
const station = { x: 120, z: 1200 };

it('locates the station tram platforms and three destination areas in local metres', () => {
  for (const [x, z, name] of [[120, 1200, 'Hauptbahnhof'], [300, -970, 'Campus Westend'], [-735, 1020, 'Skyline Plaza'], [1312, 403, 'MyZeil']] as const)
    expect(city.landmarksNear({ x, z }, 80).some(l => l.name.includes(name))).toBe(true);
});

it('indexes both railway and tram approaches and mapped roadside features', () => {
  const d = city.details!;
  const kinds = new Set([...d.lines.near(station, 650)].map(l => l.kind));
  for (const kind of ['tram', 'rail', 'cycle'] as const) expect(kinds.has(kind)).toBe(true);
  expect(d.signals.near(station, 200).size).toBeGreaterThan(0);
  expect(d.trees.near(station, 200).size).toBeGreaterThan(0);
  expect(d.stops.near(station, 200).size).toBeGreaterThan(0);
});

it('builds visible paired rails at the station and draws the local map with finite coordinates', async () => {
  await city.loadAround(station, 500);
  const scene = new THREE.Group();
  for (const square of city.loaded.values()) {
    addMappedWays(scene, { square, town: city, seed: 1, nodes: [], roads: [], crossings: [], buildings: [], blocks: [], trees: [], barriers: [], land: [] });
  }
  expect(scene.children.length).toBeGreaterThan(0);
  for (const mesh of scene.children as THREE.InstancedMesh[]) expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
  const colors = new Set<string>();
  const context = new Proxy({}, {
    get: () => (...args: unknown[]) => {
      if (args.some(n => typeof n === 'number' && !Number.isFinite(n))) throw Error('Invalid map coordinate');
    },
    set: (_, key, value) => { if (key === 'strokeStyle') colors.add(value); return true; },
  }) as CanvasRenderingContext2D;
  drawTown(context, city, station, 400, {} as Parameters<typeof drawTown>[4], []);
  expect(colors.has('#985082')).toBe(true);
  expect(colors.has('#737888')).toBe(true);
});

it('keeps named bakeries and distinct tram boarding locations around Hauptbahnhof', () => {
  const d = city.details!;
  const nearby = [...d.businesses.near(station, 180)];
  expect(nearby.some(b => b.category === 'bakery' && b.name === 'Der Bäcker Eifler')).toBe(true);
  const stops = [...d.platforms.near(station, 250)].filter(p => p.name === 'Hauptbahnhof/Münchener Straße');
  expect(stops).toHaveLength(2);
  expect(stops.filter(p => p.shelter)).toHaveLength(1);
  expect([...d.platforms.near(station, 300)].some(p => p.shape.length > 3)).toBe(true);
});

it('matches real establishments to street-facing windows inside their own footprint', async () => {
  const { businessAt } = await import('../src/render/town/blocks/business');
  const { sidesOf } = await import('../src/render/town/blocks/plan');
  const { isInside } = await import('../src/core/town');
  await city.loadAround(station, 500);
  const names = new Set<string>();
  for (const square of city.loaded.values()) for (const block of square.blocks) {
    for (const side of sidesOf(block, city)) {
      const shop = businessAt(city, block, side);
      if (!shop) continue;
      expect(side.isFront && isInside(shop, block.outline)).toBe(true);
      names.add(shop.name);
    }
  }
  expect(names.size).toBeGreaterThan(10);
});

it('places tram shelters off the driving lanes near Hauptbahnhof', async () => {
  const { platformSite } = await import('../src/render/town/platforms');
  await city.loadAround(station, 650);
  const platforms = [...city.details!.platforms.near(station, 500)];
  const sites = platforms.flatMap(p => {
    const site = platformSite(city, p);
    if (!site) return [];
    expect(city.network.onRoad(site) || city.hitsBuilding(site)).toBe(false);
    // A long platform can be served at a point along its surveyed edge instead of the centre.
    let gap = Math.hypot(site.x-p.x, site.z-p.z);
    for (let i=1; i<p.shape.length; i++) {
      const a = p.shape[i-1], b = p.shape[i], dx = b.x-a.x, dz = b.z-a.z;
      const t = Math.max(0, Math.min(1, ((site.x-a.x)*dx + (site.z-a.z)*dz)/(dx*dx + dz*dz || 1)));
      gap = Math.min(gap, Math.hypot(site.x-a.x-dx*t, site.z-a.z-dz*t));
    }
    expect(gap).toBeLessThan(3.01);
    return [{ ...site, name: p.name }];
  });
  expect(sites.some(s => s.shelter && s.name.startsWith('Hauptbahnhof'))).toBe(true);
});

it('runs a tram within sight of the Hauptbahnhof district', async () => {
  const { Traffic } = await import('../src/core/traffic');
  const { Hazards } = await import('../src/core/hazards');
  const { seeded } = await import('../src/core/random');
  const player = { ...station, heading: 0, speed: 0, steer: 0, reverse: false };
  const traffic = new Traffic(seeded(42), player, 1, 0, city, new Hazards(city, 42, { hazards: true, density: 'normal' }));
  const tram = traffic.cars.find(c => c.model === 'tram');
  expect(tram).toBeDefined();
  const { x, z } = tram!;
  expect(Math.hypot(x - station.x, z - station.z)).toBeLessThan(250);
  for (let i=0; i<300; i++) traffic.update(1/30, i/30, { car: player, signal: 0 });
  expect(Math.hypot(tram!.x-x, tram!.z-z)).toBeGreaterThan(1);
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ambientSound, levelsAt, strokesAt, surroundingsAt, transmissionOf } from '../src/audio/ambience';
import type { Conditions } from '../src/core/conditions';
import { createCity, PRACTICE_TOWN } from '../src/core/town';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const town = createCity({ streets: read('streets'), land: read('land'), life: read('life'), places: read('places'), square: async (key) => read(key) }, 'Innenstadt');
const DAY: Conditions = { daytime: 'day', weather: 'clear' };
const NIGHT: Conditions = { daytime: 'night', weather: 'clear' };
const at = (x: number, z: number, conditions = DAY) => levelsAt(surroundingsAt(town, { x, z }), conditions);
/** Places on the map: the middle of the towers, the Zeil, the Main at the Eiserner Steg, a street in Eschersheim, Schwanheim */
const towers = town.squares!.skyline!.filter((t) => Math.hypot(t.outline[0].x - 500, t.outline[0].z - 800) < 700).map((t) => t.outline[0]);
const BANKS = { x: towers.reduce((s, p) => s + p.x, 0) / towers.length, z: towers.reduce((s, p) => s + p.z, 0) / towers.length };
const shop = town.life!.shops.near({ x: 1400, z: 480 }, 60).values().next().value!;
const district = (name: string) => createCity({ streets: read('streets'), land: [], square: async (key) => read(key) }, name).start;

describe('the sound of a place', () => {
  it('has birds in residential streets by day, but not at night, and fewer in rain and winter', () => {
    const home = district('Eschersheim');
    const birds = (conditions: Conditions) => at(home.x, home.z, conditions).birds;
    expect(birds(DAY)).toBeGreaterThan(0.1);
    expect(birds(NIGHT)).toBe(0);
    expect(birds({ ...DAY, weather: 'rain' })).toBeLessThan(birds(DAY) / 2);
    expect(birds({ ...DAY, solarTime: Date.UTC(2026, 0, 10, 12) })).toBeLessThan(birds(DAY) / 2);
  });

  it('hums between the towers and talks in the shopping street', () => {
    expect(at(BANKS.x, BANKS.z).city).toBeGreaterThan(0.6);
    expect(at(shop.x, shop.z).voices).toBeGreaterThan(0.5);
    expect(at(shop.x, shop.z, NIGHT).voices).toBeLessThan(0.2);
    const home = district('Eschersheim');
    expect(at(home.x, home.z).city).toBe(0);
  });

  it('hears the river only beside it', () => {
    const main = town.land.filter((l) => l.kind === 'water').sort((a, b) => b.rings[0].length - a.rings[0].length)[0].rings[0];
    const bank = main.find((p) => surroundingsAt(town, p).water > 0.9)!;
    expect(at(bank.x, bank.z, NIGHT).water).toBeGreaterThan(0.5);
    expect(at(shop.x, shop.z).water).toBe(0);
  });

  it('hears planes only in the south and west, and not at night', () => {
    const { x, z } = district('Schwanheim');
    expect(at(x, z).planes).toBeGreaterThan(0);
    expect(at(x, z, NIGHT).planes).toBe(0);
    const north = district('Eschersheim');
    expect(at(north.x, north.z).planes).toBe(0);
    expect(surroundingsAt(PRACTICE_TOWN, { x: 0, z: 9000 }).isUnderPlanes).toBe(false);
  });

  it('never plays everything at once', () => {
    const all = { place: { main: 0, homes: 1, shops: 1, offices: 0.5, centre: 1, station: 1 }, water: 1, park: 1, church: null, isUnderPlanes: true };
    expect(Object.values(levelsAt(all, DAY)).filter((v) => v > 0)).toHaveLength(3);
  });

  it('rings the hours and the half hours, but not at night', () => {
    expect([8 * 60, 12 * 60, 15 * 60, 12 * 60 + 30, 12 * 60 + 15, 23 * 60].map(strokesAt)).toEqual([8, 12, 3, 1, 0, 0]);
  });

  it('is quieter behind a house', () => {
    expect(transmissionOf({ x: 0, z: 0 }, { x: 40, z: 0 })).toBe(1);
    expect(transmissionOf({ x: 0, z: 0 }, { x: 40, z: 0 }, ({ x }) => x > 15 && x < 25)).toBeLessThan(0.3);
  });
});

it('leaves no nodes behind, plays few sounds at once, and is silent in a pause', () => {
  const param = () => { const p = { value: 0, target: 0, setTargetAtTime: (v: number) => void (p.target = v), setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} }; return p; };
  const live = new Set<{ until: number; onended?: () => void }>();
  let [most, ended, made] = [0, 0, 0];
  const gains: ReturnType<typeof param>[] = [];
  const node = () => ({ gain: param(), pan: param(), frequency: param(), Q: param(), type: '', loop: false, buffer: null, connect: (o: unknown) => o, disconnect() {} });
  const source = () => {
    const self = { ...node(), until: Infinity, onended: undefined as (() => void) | undefined, start() { live.add(self); }, stop(t: number) { self.until = t; } };
    made++;
    return self;
  };
  const ctx = {
    currentTime: 0, sampleRate: 100, destination: {}, createGain: () => { const n = node(); gains.push(n.gain); return n; }, createBiquadFilter: node, createStereoPanner: node,
    createBufferSource: source, createOscillator: source, createBuffer: (_: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
  };
  const home = { ...district('Eschersheim'), speed: 5, size: { length: 4, width: 1.8 } };
  const beds = 5;
  for (let t = 0; t < 1200; t += 0.05) {
    ctx.currentTime = t;
    for (const s of live) if (s.until < t) { live.delete(s); ended++; s.onended?.(); }
    ambientSound(ctx as unknown as AudioContext, home, [], DAY, false, undefined, town, t);
    most = Math.max(most, live.size - beds);
  }
  expect(made).toBeGreaterThan(100);
  expect(ended).toBeGreaterThan(made - 30);
  expect(most).toBeLessThanOrEqual(25);
  expect(gains[0].target).toBe(1);
  ambientSound(ctx as unknown as AudioContext);
  expect(gains[0].target).toBe(0);
});

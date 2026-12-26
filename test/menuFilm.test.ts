import { describe, expect, it } from 'vitest';
import { overlap } from '../src/core/car';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN, type Town } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { Film, type FilmFrame } from '../src/render/menu/Film';
import { HIGHEST } from '../src/render/menu/shots';
import { frankfurt } from './helpers/city';

const DT = 1 / 30;

/** Runs the film behind the menu together with the traffic, as the game does. */
function watch(town: Town, seconds: number, seed: number, see: (frame: FilmFrame, before: FilmFrame | null, film: Film, traffic: Traffic) => void, calm = false) {
  const traffic = new Traffic(seeded(seed), undefined, 1, undefined, town);
  const film = new Film(town, calm, seeded(seed + 1));
  let before: FilmFrame | null = null;
  for (let t = 0; t < seconds; t += DT) {
    traffic.update(DT, t, null);
    const frame = film.update(DT, t, traffic.cars);
    see(frame, before, film, traffic);
    before = frame;
  }
}

const TOWNS: [string, () => Promise<Town>][] = [
  ['the practice town', async () => PRACTICE_TOWN],
  ['Frankfurt', async () => {
    const town = frankfurt();
    await town.loadAround(town.start, 720);
    return town;
  }],
];

describe.each(TOWNS)('the film behind the menu in %s', (_, load) => {
  it('drives smoothly on the road, past houses and other cars', async () => {
    const town = await load();
    const kinds = new Set<string>();
    let [dark, withStar, frames, cuts] = [0, 0, 0, 0];
    for (const seed of [5, 11]) {
      watch(town, 110, seed, (frame, before, film, { cars }) => {
        const { eye, aim, star } = frame;
        frames++;
        kinds.add(film.kind!);
        cuts += Number(frame.isCut);
        dark += Number(frame.light < 0.5);
        withStar += Number(!!star);
        for (const v of [eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, frame.fov]) expect(Number.isFinite(v)).toBe(true);
        expect(eye.y).toBeGreaterThan(0.3);
        expect(eye.y).toBeLessThan(HIGHEST);
        expect(town.hitsBuilding(eye)).toBe(false);
        const { far, road } = town.network.locate(eye);
        expect(far < road.half + 0.9 || town.network.onRoad(eye)).toBe(true);
        if (star) {
          expect(cars).toContain(star);
          expect(cars.some((c) => c !== star && overlap(c, star))).toBe(false);
        }
        if (!before || frame.isCut) return;
        // The camera is never faster than the car and its own movement together.
        expect(Math.hypot(eye.x - before.eye.x, eye.y - before.eye.y, eye.z - before.eye.z)).toBeLessThan(30 * DT);
        const turned = Math.atan2(aim.x - eye.x, aim.z - eye.z) - Math.atan2(before.aim.x - before.eye.x, before.aim.z - before.eye.z);
        expect(Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned)))).toBeLessThan(4 * DT);
        expect(Math.abs(frame.fov - before.fov)).toBeLessThan(3);
      });
    }
    expect(kinds.size).toBeGreaterThan(3);
    expect(withStar / frames).toBeGreaterThan(0.6);
    expect(dark / frames).toBeLessThan(0.12);
    expect(frames / cuts / 30).toBeGreaterThan(4);
  });
  it('stands still for people who do not like motion', async () => {
    const town = await load();
    const seen = new Set<string>();
    watch(town, 25, 3, ({ eye, aim, fov, light }) => seen.add(JSON.stringify([eye, aim, fov, light])), true);
    expect(seen.size).toBe(1);
  });
});

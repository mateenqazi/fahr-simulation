import { afterEach, describe, expect, it, vi } from 'vitest';
import { easier, MOST_TRIES, readAttempt, writeAttempt } from '../src/app/recovery';
import { CHECKPOINT_VERSION, mapKey, readCheckpoint, resume, type Checkpoint } from '../src/core/checkpoint';
import { mapOf, type SavedRoute } from '../src/core/routing';
import { prepareSession, type Session } from '../src/core/session';
import { PRACTICE_TOWN, spotAt } from '../src/core/town';

const town = PRACTICE_TOWN;
const { x, z, heading } = town.start;
const start = { x, z, heading };
const NOW = 1_800_000_000_000;
const session = (more: Partial<Session> = {}): Session => ({ kind: 'exam', seed: 7, map: 'practice', minutes: 20, withTask: true, start, conditions: { daytime: 'night', weather: 'rain' }, ...more });
const checkpoint = (more: Partial<Checkpoint> = {}): Checkpoint => ({ version: CHECKPOINT_VERSION, map: mapKey(town), saved: NOW, session: session(), pose: start, time: 200, passed: 4, faults: 1, ...more });
const read = (data: unknown, now = NOW) => readCheckpoint(JSON.parse(JSON.stringify(data)), now);

afterEach(() => vi.unstubAllGlobals());

describe('a kept drive', () => {
  it('is read as it was written, and expires after half a day', () => {
    expect(read(checkpoint())).toEqual(JSON.parse(JSON.stringify(checkpoint())));
    expect(read(checkpoint(), NOW + 11 * 3_600_000)).not.toBeNull();
    expect(read(checkpoint(), NOW + 13 * 3_600_000)).toBeNull();
    expect(read(checkpoint(), NOW - 3_600_000)).toBeNull();
  });

  it('is ignored when it is damaged or from another version', () => {
    const broken = [null, 5, 'x', [], {}, checkpoint({ version: 99 }), { ...checkpoint(), pose: { x: 1 } }, { ...checkpoint(), session: null }, { ...checkpoint(), time: 'long' },
      { ...checkpoint(), session: { ...session(), kind: 'race' } }, { ...checkpoint(), session: { ...session(), route: { id: 3 } } }, { ...checkpoint(), left: 'many' }];
    for (const data of broken) expect(read(data)).toBeNull();
  });

  it('never goes on as a test', () => {
    for (const kind of ['exam', 'practice'] as const) {
      const again = resume(town, checkpoint({ session: session({ kind, preparation: true }) }));
      if (typeof again === 'string') throw new Error(again);
      expect(again.session).toMatchObject({ kind: 'free', seed: 7, conditions: { daytime: 'night', weather: 'rain' } });
      expect(again.session.minutes ?? again.session.withTask ?? again.session.preparation).toBeUndefined();
      expect(again.notes[0]).toContain('without a grade');
      expect(() => prepareSession(town, again.session)).not.toThrow();
    }
  });

  it('does not begin on another map, and says when the place is another one', () => {
    expect(resume(town, checkpoint({ map: 'frankfurt:1:2' }))).toMatch(/map has changed/);
    const away = resume(town, checkpoint({ session: session({ kind: 'free' }), pose: { x: 9999, z: 9999, heading: 0 } }));
    if (typeof away === 'string') throw new Error(away);
    expect(away.session.start).toEqual(start);
    expect(away.notes[0]).toContain('usual start');
    const inside = resume(town, checkpoint({ session: session({ kind: 'free' }), pose: { x: town.start.link.to.x, z: town.start.link.to.z, heading } }));
    if (typeof inside === 'string') throw new Error(inside);
    expect(spotAt(town, inside.session.start!, inside.session.start!.heading)).not.toBeNull();
  });

  it('keeps the points of a route that are still ahead', () => {
    const link = town.start.link;
    const poses = [link, ...link.to.arms.map((a) => a.out).filter((l) => !l.closed && l.road !== link.road)].slice(0, 2).map((l) => {
      const p = l.path.beside(l.path.length / 2 + 5, l.lanes[0]);
      return { x: p.x, z: p.z, heading: p.heading };
    });
    const route: SavedRoute = { id: 'r', name: 'R', map: mapOf(town), start, via: poses, created: '', validation: { by: 'A', date: 'B' } };
    const again = resume(town, checkpoint({ session: session({ kind: 'route', route, start: undefined }), left: 1 }));
    if (typeof again === 'string') throw new Error(again);
    expect(again.session.kind).toBe('route');
    expect(again.session.route!.via).toEqual([poses[1]]);
    // Nobody has approved what is left of it.
    expect(again.session.route!.validation).toBeUndefined();
    const done = resume(town, checkpoint({ session: session({ kind: 'route', route, start: undefined }), left: 0 }));
    expect(typeof done !== 'string' && done.session.kind).toBe('free');
  });
});

describe('trying again', () => {
  it('asks less of the graphics card each time', () => {
    expect([0, 1, 2, 3].map(easier)).toEqual([{ low: false, webgl: false }, { low: false, webgl: false }, { low: true, webgl: false }, { low: true, webgl: true }]);
  });
  it('reads nothing dangerous from the storage and works without one', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) });
    expect(readAttempt()).toEqual({ tries: 0, resume: false });
    writeAttempt({ tries: 2, resume: true });
    expect(readAttempt()).toEqual({ tries: 2, resume: true });
    for (const bad of ['{', '{"tries":-4}', '{"tries":"x"}', 'null', '{"tries":1.5}']) {
      data.set('fahrsimulation-recovery', bad);
      expect(readAttempt().tries).toBe(0);
    }
    data.set('fahrsimulation-recovery', '{"tries":999}');
    expect(readAttempt().tries).toBe(MOST_TRIES + 1);
    vi.stubGlobal('sessionStorage', undefined);
    expect(readAttempt().tries).toBe(0);
    expect(() => writeAttempt(null)).not.toThrow();
  });
});

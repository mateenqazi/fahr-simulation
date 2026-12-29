import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Daytime } from '../src/core/conditions';
import { LIGHTS, needleAt, SCENES, sceneFile, STEPS } from '../src/app/loading';

const read = (file: string) => readFileSync(file, 'utf8');

describe('loading screen', () => {
  it('moves the bar only forwards, to the end', () => {
    const ends = Object.values(STEPS).map((s) => s.until);
    ends.forEach((end, n) => expect(end).toBeGreaterThan(ends[n - 1] ?? 0));
    expect(ends.at(-1)).toBe(1);
    expect(Object.values(STEPS).map((s) => s.light)).toEqual(['red', 'red', 'red', 'yellow', 'yellow', 'green']);
  });
  it('ends with the needle at 50 on the scale of the speedometer', () => {
    // The scale has 60 km/h from -120 to 120 degrees.
    expect(needleAt(0)).toBe(-120);
    expect(needleAt(1)).toBe(-120 + (240 / 60) * 50);
  });
  it('animates only what goes on while the page is busy', () => {
    const css = read('src/styles/loading/loading.css');
    const frames = [...css.matchAll(/@keyframes \w+ \{(.*)\}/g)].map((m) => m[1]).join();
    const changed = [...frames.matchAll(/([\w-]+):/g)].map((m) => m[1]);
    expect(changed.length).toBeGreaterThan(5);
    expect(new Set(changed)).toEqual(new Set(['transform', 'opacity', 'visibility']));
  });
  it('has three light pictures for each light, and no video', () => {
    const used = new Set((Object.keys(LIGHTS) as Daytime[]).flatMap((daytime) => Array.from({ length: SCENES }, (_, n) => sceneFile(daytime, n))));
    expect(readdirSync('public/start').filter((f) => !f.startsWith('.')).map((f) => `start/${f}`).sort()).toEqual([...used].sort());
    // A visitor loads the three of one light.
    for (const file of used) expect(statSync(`public/${file}`).size, file).toBeLessThan(200_000);
    expect(read('index.html')).not.toMatch(/<video/);
    expect(read('index.html').match(/<div id="loadingScenes"[^>]*>(<img alt="" \/>)+<\/div>/)![0].match(/<img/g)).toHaveLength(SCENES);
  });
  it('goes through all places without a gap', () => {
    const css = read('src/styles/loading/loading.css');
    const [, seconds] = css.match(/animation: scene (\d+)s/)!;
    const delays = [...css.matchAll(/data-moving\] img:nth-child\(\d\) \{ animation-delay: (-?\d+)s/g)].map(([, s]) => Number(s));
    expect(delays).toHaveLength(SCENES);
    for (let n = 1; n < SCENES; n++) expect(delays[n] - delays[n - 1]).toBe(Number(seconds) / SCENES);
  });
  it('shows each tip once in every round', () => {
    const tips = read('index.html').match(/<ul class="tips">[\s\S]*?<\/ul>/)![0].match(/<li>/g)!;
    expect(tips).toHaveLength(6);
  });
});

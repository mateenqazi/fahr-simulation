import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FILMS, needleAt, STEPS } from '../src/app/loading';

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
  it('has a real film and a light first picture for each time of day', () => {
    const used = new Set(Object.values(FILMS).flatMap((name) => [`${name}.mp4`, `${name}.webp`]));
    for (const file of used) expect(existsSync(`public/start/${file}`), file).toBe(true);
    expect(readdirSync('public/start').filter((f) => !f.startsWith('.')).sort()).toEqual([...used].sort());
    const sizes = [...used].map((file) => ({ file, size: statSync(`public/start/${file}`).size }));
    for (const { file, size } of sizes) if (file.endsWith('.webp')) expect(size, file).toBeLessThan(200_000);
    // A visitor loads only one of them, and the town needs the same line at that time.
    for (const { file, size } of sizes) if (file.endsWith('.mp4')) expect(size, file).toBeLessThan(2_700_000);
    // The film only starts by itself without sound and inside of the page.
    expect(read('index.html')).toMatch(/<video id="loadingFilm" muted loop playsinline/);
  });
  it('shows each tip once in every round', () => {
    const tips = read('index.html').match(/<ul class="tips">[\s\S]*?<\/ul>/)![0].match(/<li>/g)!;
    expect(tips).toHaveLength(6);
  });
});

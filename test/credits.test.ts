import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');

it('keeps credits available in both towns and links the map to its source', () => {
  const page = read('index.html');
  const menu = page.slice(page.indexOf('<main'), page.indexOf('</main>'));
  expect(menu).toContain('href="%BASE_URL%credits.html"');
  expect(menu).not.toMatch(/<[^>]*class="credit"[^>]*>[^<]*<a href="%BASE_URL%credits.html"/);
  expect(page.match(/href="https:\/\/www\.openstreetmap\.org\/copyright"/g)).toHaveLength(4);
});

it('ships the notices for the renderer, decoders and runtime', () => {
  const credits = read('public/credits.html');
  for (const name of ['three', 'meshoptimizer', 'earcut', 'basis-NOTICE', 'Apache-2.0', 'ktx-parse', 'zstddec', 'vite']) {
    const file = 'licenses/' + name + '.txt';
    expect(credits).toContain('href="' + file + '"');
    expect(read('public/' + file)).toMatch(/copyright/i);
  }
  expect(read('public/licenses/three.txt')).toBe(read('node_modules/three/LICENSE'));
  for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    const shipped = readFileSync('public/basis/' + file);
    const upstream = readFileSync('node_modules/three/examples/jsm/libs/basis/' + file);
    expect(shipped.every((byte, i) => byte === upstream[i]) && shipped.length === upstream.length).toBe(true);
  }
});

it('offers the Frankfurt database and identifies its license', () => {
  const page = read('public/credits.html');
  expect(page).toContain('href="maps/frankfurt.json.gz" download');
  expect(page).toContain('href="maps/LICENSE.txt"');
  for (const text of [page, read('public/maps/LICENSE.txt')]) {
    expect(text).toContain('https://opendatacommons.org/licenses/odbl/1-0/');
    expect(text).toContain('https://www.openstreetmap.org/copyright');
    expect(text).toContain('Hessen INSPIRE');
    expect(text).toContain('https://www.govdata.de/dl-de/zero-2-0');
  }
});

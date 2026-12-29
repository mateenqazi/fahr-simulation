import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
// @ts-expect-error The configuration is plain JavaScript.
import config from '../vite.config.mjs';

it('offers the tram roads and markets of the program in the map download, and names them in its licence', () => {
  let file!: Uint8Array;
  const plugin = config.plugins.find((p: { name: string }) => p.name === 'frankfurt-map-download');
  plugin.generateBundle.call({ emitFile: ({ source }: { source: Uint8Array }) => { file = source; } });
  const { notice, files, observations } = JSON.parse(gunzipSync(file).toString());
  // They are on the website beside the map; a second copy would triple the download.
  expect(observations).toBeUndefined();
  expect(notice).toContain('frankfurt/observations/');
  expect(file.length).toBeLessThan(8_000_000);
  expect(files['transport.json']).toEqual(JSON.parse(readFileSync('src/core/town/transport.json', 'utf8')));
  for (const name of Object.keys(files).filter((name) => !files['streets.json'].squares.includes(name.slice(0, -5)))) expect(notice).toContain(name);
});

it('names the licence of the live weather and says who sees the IP address', () => {
  for (const page of ['index.html', 'public/credits.html']) {
    const text = readFileSync(page, 'utf8');
    expect(text).toContain('https://creativecommons.org/licenses/by/4.0/');
    expect(text).toMatch(/IP address/);
  }
});

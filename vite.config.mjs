import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';

const download = 'maps/frankfurt.json.gz';

// Make the exact ODbL database for each release available as one download.
// Use the game's square index so a missing tile fails the build.
function mapDownload() {
  const read = (file) => readFileSync(new URL('./public/maps/' + file, import.meta.url), 'utf8');
  const streets = JSON.parse(read('frankfurt/streets.json'));
  const files = { 'streets.json': streets };
  for (const key of ['districts', 'details', 'life', 'houses', 'fords', 'roads', 'buslanes', 'access', 'names', 'objects', 'terrain', 'addresses', 'land', 'places', ...streets.squares]) {
    files[key + '.json'] = JSON.parse(read('frankfurt/' + key + '.json'));
  }
  // The tram roads and markets come from the same map, but are built into the program.
  files['transport.json'] = JSON.parse(readFileSync(new URL('./src/core/town/transport.json', import.meta.url), 'utf8'));
  return gzipSync(JSON.stringify({ notice: read('LICENSE.txt'), files }));
}

export default defineConfig({
  base: process.env.PAGES_BUILD === '1' ? '/fahr-simulation/' : '/',
  plugins: [{
    name: 'simulator-license',
    generateBundle() {
      const source = readFileSync(new URL('./LICENSE', import.meta.url), 'utf8');
      this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source });
    },
  }, {
    name: 'frankfurt-map-download',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: download, source: mapDownload() });
    },
    configureServer(server) {
      server.middlewares.use(server.config.base + download, (_request, response) => {
        response.setHeader('Content-Type', 'application/gzip');
        response.end(mapDownload());
      });
    },
  }],
});

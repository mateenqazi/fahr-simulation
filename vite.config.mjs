import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';
import { quietVision } from './tools/quietVision.mjs';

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
  const observations = {};
  const folder = new URL('./public/maps/frankfurt/observations/', import.meta.url);
  for (const name of readdirSync(folder).sort()) {
    if (name.endsWith('.json')) observations[name] = JSON.parse(read('frankfurt/observations/' + name));
    if (name.endsWith('.png')) observations[name] = readFileSync(new URL(name, folder)).toString('base64');
  }
  // The tram roads and markets come from the same map, but are built into the program.
  files['transport.json'] = JSON.parse(readFileSync(new URL('./src/core/town/transport.json', import.meta.url), 'utf8'));
  return gzipSync(JSON.stringify({ notice: read('LICENSE.txt'), files, observations }));
}

let outDir;
/** Packs the map and the 3D models of the finished website. `loadPacked` in src/packed.ts unpacks them: nothing is lost. */
function pack(folder, ending) {
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !entry.name.endsWith(ending)) continue;
    const file = join(entry.parentPath, entry.name);
    writeFileSync(`${file}.gz`, gzipSync(readFileSync(file), { level: 9 }));
    rmSync(file);
  }
}

export default defineConfig({
  base: process.env.PAGES_BUILD === '1' ? '/fahr-simulation/' : '/',
  plugins: [quietVision(), {
    // Search engines and link previews need whole addresses. Only the owner knows them: SITE_URL=https://example.org/folder/
    name: 'site-address',
    transformIndexHtml() {
      if (!process.env.SITE_URL) return [];
      const site = new URL(process.env.SITE_URL.replace(/\/*$/, '/')).href;
      const link = (attrs) => ({ tag: 'link', attrs, injectTo: 'head' });
      const meta = (property, content) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' });
      return [link({ rel: 'canonical', href: site }), link({ rel: 'alternate', hreflang: 'en', href: `${site}?lang=en` }), link({ rel: 'alternate', hreflang: 'de', href: `${site}?lang=de` }),
        link({ rel: 'alternate', hreflang: 'x-default', href: site }), meta('og:url', site), meta('og:image', `${site}start/day-1.webp`)];
    },
  }, {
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
  }, {
    name: 'smaller-website',
    apply: 'build',
    config: () => ({ define: { 'import.meta.env.VITE_PACKED': 'true' } }),
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      // three.js brings its own copy of the texture reader; the program uses the one in public/basis.
      for (const name of Object.keys(bundle)) if (/basis_transcoder/.test(name)) delete bundle[name];
    },
    closeBundle() {
      pack(join(outDir, 'maps/frankfurt'), '.json');
      pack(join(outDir, 'models'), '.glb');
    },
  }],
});

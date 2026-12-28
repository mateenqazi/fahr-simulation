// Writes the surface and the parking of all roads of the game, after importCity.mjs has made the roads:
//   node tools/importRoadTags.mjs data/city public/maps/frankfurt
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { place } from './coordinates.mjs';

const [, , from, to] = process.argv;
const ways = new Map();
let date = '';
for (const file of readdirSync(from).filter((f) => f.endsWith('.json'))) {
  const { elements, osm3s } = JSON.parse(readFileSync(`${from}/${file}`, 'utf8'));
  const day = osm3s?.timestamp_osm_base?.slice(0, 10) ?? '';
  if (day > date) date = day;
  for (const e of elements) if (e.type === 'way' && e.geometry && /^(trunk|primary|secondary|tertiary|unclassified|residential)/.test(e.tags?.highway ?? '')) ways.set(e.id, e);
}
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
// Its own cache: a running development server keeps the usual one.
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
try {
  const { createCity } = await server.ssrLoadModule('/src/core/town/index.ts');
  const { roadTagsOn } = await server.ssrLoadModule('/tools/roadTags.ts');
  const town = createCity({ streets: read('streets'), land: [], square: async (key) => read(key) }, 'Innenstadt');
  // All houses of the city, because places for cars must not lie in them.
  await town.loadAround(town.middle, town.size);
  const tags = roadTagsOn([...ways.values()], place, town.network.roads, town.hitsBuilding, date);
  writeFileSync(`${to}/roads.json`, JSON.stringify(tags));
  console.log(ways.size, 'source ways,', tags.roads, 'roads,', Object.keys(tags.surface).length, 'with another surface');
  console.log(tags.count);
} finally {
  await server.close();
}

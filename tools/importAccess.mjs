// Writes who may use the roads (closed streets, "Anlieger frei", cycle streets, cycling against a one-way street), after importCity.mjs:
//   node tools/importAccess.mjs data/city public/maps/frankfurt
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
  for (const e of elements) {
    if (e.type !== 'way' || !e.geometry || !/^(trunk|primary|secondary|tertiary|unclassified|residential)/.test(e.tags?.highway ?? '')) continue;
    // importCity.mjs has left these out, so no road of the game comes from them.
    if ([e.tags.access, e.tags.motor_vehicle].some((v) => v === 'no' || v === 'private')) continue;
    ways.set(e.id, { id: e.id, tags: e.tags, geometry: e.geometry });
  }
}
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
// Its own cache: a running development server keeps the usual one.
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
try {
  const { createCity } = await server.ssrLoadModule('/src/core/town/index.ts');
  const { accessOn } = await server.ssrLoadModule('/tools/access.ts');
  const streets = read('streets');
  // Without the old file: its closed roads would hide the others.
  const { network } = createCity({ streets, land: [], buslanes: read('buslanes'), square: async (key) => read(key) }, 'Innenstadt');
  const starts = new Set(streets.districts.map((d) => network.nodes[d.from].arms.map((arm) => arm.out).find((l) => l.to.id === d.to)));
  const { file, report } = accessOn([...ways.values()], place, network, starts, date);
  writeFileSync(`${to}/access.json`, JSON.stringify(file));
  console.log(report.join('\n'));
  console.log(file.count);
} finally {
  await server.close();
}

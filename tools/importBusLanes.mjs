// Writes the bus lanes and the green arrows for bicycles, after importCity.mjs has made the roads:
//   node tools/importBusLanes.mjs data/city public/maps/frankfurt
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { place } from './coordinates.mjs';

const [, , from, to] = process.argv;
const ways = new Map();
const nodes = new Map();
let date = '';
for (const file of readdirSync(from).filter((f) => f.endsWith('.json'))) {
  const { elements, osm3s } = JSON.parse(readFileSync(`${from}/${file}`, 'utf8'));
  const day = osm3s?.timestamp_osm_base?.slice(0, 10) ?? '';
  if (day > date) date = day;
  for (const e of elements) {
    if (e.type === 'way' && e.geometry && /^(trunk|primary|secondary|tertiary|unclassified|residential)/.test(e.tags?.highway ?? '')) ways.set(e.id, e);
    if (e.type === 'node' && e.tags?.['red_turn:right:bicycle'] === 'yes') nodes.set(e.id, e);
  }
}
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
// Its own cache: a running development server keeps the usual one.
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
try {
  const { createCity } = await server.ssrLoadModule('/src/core/town/index.ts');
  const { busLanesOn, greenArrowsOn } = await server.ssrLoadModule('/tools/busLanes.ts');
  // Without the old file: its lanes would change the exits.
  const { links } = createCity({ streets: read('streets'), land: [], square: async (key) => read(key) }, 'Innenstadt').network;
  const file = busLanesOn([...ways.values()], place, links, date);
  const { arrows, unmatched } = greenArrowsOn([...nodes.values()], [...ways.values()], place, links);
  file.arrows = arrows;
  Object.assign(file.count, { greenArrows: arrows.length, greenArrowsUnmatched: unmatched });
  writeFileSync(`${to}/buslanes.json`, JSON.stringify(file));
  console.log(file.count);
  for (const [id, entry] of Object.entries(file.lanes)) {
    const { road, path, to: node, arrival } = links[id];
    console.log(id, road.name, Math.round(path.length), entry.join(' '), arrival.control, Math.round(path.length - node.reach - entry[1]), 'm to the junction');
  }
} finally {
  await server.close();
}

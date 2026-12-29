// Says for each district what the roads of the simulator have and what is missing:
//   node tools/roadReport.mjs data/city [public/maps/frankfurt] [docs/coverage/roads.md]
// The first folder is the raw OpenStreetMap extract. It is only read.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { place } from './coordinates.mjs';

const [raw, map = 'public/maps/frankfurt', out = 'docs/coverage/roads.md'] = process.argv.slice(2);
if (!raw) throw new Error('Please name the folder with the raw extract.');
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const read = (name) => json(join(map, `${name}.json`));
const root = resolve(import.meta.dirname, '..');

const vite = await createServer({ root, configFile: false, server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
const { createCity, knowsLanes, LEVELS } = await vite.ssrLoadModule('/src/core/town/index.ts');
const { isFast } = await vite.ssrLoadModule('/src/core/routing/index.ts');
const files = Object.fromEntries(['streets', 'land', 'fords', 'roads', 'buslanes', 'access', 'names', 'objects', 'terrain'].map((n) => [n, read(n)]));
const town = createCity({ ...files, square: async (key) => read(key) }, 'Innenstadt');
const { network, terrain } = town;

/** The districts with their real borders */
const SAME_BOUNDARY = new Set(['Bergen-Enkheim', 'Kalbach-Riedberg', 'Nieder-Erlenbach', 'Nieder-Eschbach', 'Harheim']);
const areaFile = json(join(raw, 'layers/areas.json'));
const areas = (areaFile.elements ?? areaFile).filter(({ tags }) => tags?.admin_level === (SAME_BOUNDARY.has(tags?.name) ? '9' : '10')).map(({ tags, members }) => {
  const edges = members.filter((m) => m.geometry && (m.role === 'outer' || m.role === 'inner')).flatMap((m) => {
    const line = m.geometry.map(place);
    return line.slice(1).map((p, k) => [line[k], p]);
  });
  return { name: tags.name.replace(/^(Westend|Nordend|Sachsenhausen) /, '$1-'), edges };
});
const isIn = (edges, p) => {
  let inside = false;
  for (const [a, b] of edges) if (a.z > p.z !== b.z > p.z && p.x < a.x + ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z)) inside = !inside;
  return inside;
};
const districtOf = (p) => areas.find((a) => isIn(a.edges, p))?.name ?? 'Outside the city';

const rows = new Map();
const row = (p) => {
  const name = districtOf(p);
  if (!rows.has(name)) rows.set(name, { roads: 0, fast: 0, wide: 0, approaches: 0, arrows: 0, bridges: 0, tunnels: 0, wider: 0, levels: 0 });
  return rows.get(name);
};
for (const road of network.roads) {
  const r = row(road.path.pose(road.path.length / 2));
  r.roads += road.path.length;
  if (road.links.some((l) => !l.closed && isFast(l))) r.fast += road.path.length;
  if (road.links[0].lanes.length > 1) r.wide += road.path.length;
  for (const link of road.links) if (!link.closed && link.lanes.length > 1 && link.arrival.control !== 'bend') {
    r.approaches++;
    if (knowsLanes(link)) r.arrows++;
  }
}
for (const l of LEVELS) row({ x: l.at[0], z: l.at[1] }).levels++;

const DRIVEN = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^(unclassified|residential|living_street)$/;
const seen = new Set();
let motorway = 0;
const dates = new Set();
for (const name of readdirSync(raw).filter((n) => /^frankfurt-\d+\.json$/.test(n))) {
  const data = json(join(raw, name));
  if (data.osm3s?.timestamp_osm_base) dates.add(data.osm3s.timestamp_osm_base.slice(0, 10));
  for (const { type, id, tags, geometry } of data.elements) {
    if (type !== 'way' || !geometry || !DRIVEN.test(tags?.highway ?? '') || seen.has(id)) continue;
    seen.add(id);
    const line = geometry.filter(Boolean).map(place);
    const metres = line.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - line[k].x, p.z - line[k].z), 0);
    if (tags.highway.startsWith('motorway')) motorway += metres;
    const r = row(line[line.length >> 1]);
    if (tags.bridge && tags.bridge !== 'no') r.bridges += metres;
    if (tags.tunnel && tags.tunnel !== 'no') r.tunnels += metres;
    if (Number(tags['lanes:forward'] ?? (tags.oneway === 'yes' ? tags.lanes : NaN)) > 2) r.wider += metres;
  }
}
await vite.close();

const km = (m) => (m / 1000).toFixed(1);
const sum = (key) => [...rows.values()].reduce((all, r) => all + r[key], 0);
const cells = (r) => [km(r.roads), km(r.fast), km(r.wide), r.approaches ? `${r.arrows} of ${r.approaches}` : '–', km(r.bridges), r.levels || '–', km(r.tunnels), km(r.wider)];
const total = Object.fromEntries(['roads', 'fast', 'wide', 'approaches', 'arrows', 'bridges', 'tunnels', 'wider', 'levels'].map((k) => [k, sum(k)]));
const names = [...rows.keys()].filter((n) => n !== 'Outside the city').sort((a, b) => a.localeCompare(b, 'de'));
const xs = network.nodes.map((n) => n.x), zs = network.nodes.map((n) => n.z);
const edge = (list) => `${Math.round(Math.min(...list))} to ${Math.round(Math.max(...list))}`;
const line = (list) => `| ${list.join(' | ')} |`;
writeFileSync(out, `# Roads, bridges and heights by district

Written by \`tools/roadReport.mjs\` from the map files and the OpenStreetMap extract of ${[...dates].sort().join(' and ')}. OpenStreetMap is the reference, not reality.

${line(['District', 'Roads in the game, km', 'With 70 km/h or more, km', 'Two lanes each way, km', 'Approaches with known arrows', 'Bridges in the source, km', 'Bridges kept apart in the game', 'Tunnels in the source, km', 'Three or more lanes in the source, km'])}
${line(Array(9).fill('---'))}
${[...names, ...(rows.has('Outside the city') ? ['Outside the city'] : [])].map((n) => line([n, ...cells(rows.get(n))])).join('\n')}
${line(['**All**', ...cells(total)])}

- **Edges of the map**: x ${edge(xs)} m, z ${edge(zs)} m from ${'50.1185° N, 8.663° E'}; x to the east, z to the south.
- **Motorways**: ${motorway ? `${km(motorway)} km in the source` : 'none in the source extract, and none in the game'}. The A 5, A 3, A 66, A 661 and A 648 are missing.
- **Bridges**: the land is flat where a bridge stands. At the places in the column, two streets pass each other without meeting; no bridge is raised. The kilometres count both directions of a street with separate carriageways.
- **Tunnels**: streets in tunnels are not in the game.
- **Lanes**: the game has at most two lanes in each direction. Roads with more are drawn with two.
- **Arrows**: only mapped ones are painted. At the other approaches, the lanes follow a rule and nobody makes a fault in the wrong lane.
- **Heights**: ${terrain ? 'measured ground only in the pilot area at Nibelungenplatz' : 'none'}. Everywhere else the ground is flat; that is not measured.
`);
console.log(`${names.length} districts, ${km(total.roads)} km → ${out}`);

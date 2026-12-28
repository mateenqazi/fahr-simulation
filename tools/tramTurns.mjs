// Writes the turns that are joined by mapped tram track, after importCity.mjs, transport.mjs and streetDetails.mjs:
//   node tools/tramTurns.mjs public/maps/frankfurt src/core/town/tramTurns.json
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

/** The simplified lanes lie beside the real track: metres that a turn may be off, at most and on the first 60 m behind it. Estimated by looking at the list. */
const OFF = { most: 8, behind: 7 };
const [, , from, to] = process.argv;
const read = (name) => JSON.parse(readFileSync(`${from}/${name}.json`, 'utf8'));
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
try {
  const { createCity, curve, exitsByLane, lanePath, Path, turnInto } = await server.ssrLoadModule('/src/core/town/index.ts');
  const { tramLinks } = await server.ssrLoadModule('/src/core/hazards/tram.ts');
  const town = createCity({ streets: read('streets'), land: [], details: read('details'), buslanes: read('buslanes'), square: async (key) => read(key) }, 'Innenstadt');
  const lines = tramLinks(town);
  /** Metres to the nearest mapped tram track that runs in the same direction, or against it */
  const off = ({ x, z, heading }) => {
    let least = 20;
    for (const { a, b, kind, separated } of town.details.lines.near({ x, z }, 25)) {
      if (kind !== 'tram' || separated) continue;
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      if (Math.abs(Math.cos(Math.atan2(dx, -dz) - heading)) < 0.85) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      least = Math.min(least, Math.hypot(a.x + dx * t - x, a.z + dz * t - z));
    }
    return least;
  };
  const turns = [];
  for (const link of lines) {
    const lane = link.lanes.length - 1;
    if (link.arrival.control === 'bend') continue;
    for (const exit of exitsByLane(link)[lane]) {
      if (!lines.has(exit) || turnInto(link, exit) === 'straight') continue;
      const into = exit.lanes.length - 1;
      const [way, next] = [new Path(curve(link, exit, lane, into)), lanePath(exit, into)];
      const along = (path, most, step) => Array.from({ length: Math.max(1, Math.floor(Math.min(most, path.length) / step)) }, (_, k) => off(path.pose((k + 0.5) * step)));
      const [bend, behind] = [along(way, Infinity, 2), along(next, 60, 4)];
      const mean = behind.reduce((sum, d) => sum + d, 0) / behind.length;
      if (Math.max(...bend) > OFF.most || mean > OFF.behind) continue;
      turns.push([link.id, exit.id]);
      console.log(link.road.name, '>', exit.road.name, turnInto(link, exit), Math.max(...bend).toFixed(1), mean.toFixed(1));
    }
  }
  writeFileSync(to, JSON.stringify({ roads: town.network.roads.length, turns }) + '\n');
  console.log(turns.length, 'turns');
} finally {
  await server.close();
}

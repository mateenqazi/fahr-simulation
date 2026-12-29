// Opens the simulated city for the transit tools, with the same code and files as the game.
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

/** Calls `work` with the city and a function that loads a module of the game. */
export async function withTown(work, maps = 'public/maps/frankfurt') {
  const read = (name) => JSON.parse(readFileSync(`${maps}/${name}.json`, 'utf8'));
  const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools' });
  try {
    const load = (file) => server.ssrLoadModule(`/src/${file}`);
    const { createCity } = await load('core/town/index.ts');
    const files = Object.fromEntries(['streets', 'land', 'details', 'life', 'fords', 'roads', 'buslanes', 'access', 'names'].map((name) => [name, read(name)]));
    const town = createCity({ ...files, square: async (key) => read(key) }, 'Innenstadt');
    return await work(town, load);
  } finally {
    await server.close();
  }
}

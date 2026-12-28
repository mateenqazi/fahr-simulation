// The streets of the source files, for the tools that compare the finished map with them
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { place } from './coordinates.mjs';

const CLASSES = /^(trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$/;
export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** All elements of the source files, one file after the other, and the day of the newest one */
export function eachElement(from, visit) {
  let date = '';
  for (const file of readdirSync(from).filter((f) => f.endsWith('.json'))) {
    const { elements = [], osm3s } = readJson(`${from}/${file}`);
    const day = osm3s?.timestamp_osm_base?.slice(0, 10) ?? '';
    if (day > date) date = day;
    elements.forEach(visit);
  }
  return date;
}

/** One original street with its points in metres; nothing for everything else */
export const wayOf = (e) => (e.type === 'way' && e.geometry && CLASSES.test(e.tags?.highway ?? '') ? { id: e.id, tags: e.tags, points: e.geometry.map(place) } : undefined);

/** Why importCity.mjs leaves out a street before it begins; empty for all others. The same rules as there. */
export function reasonOut({ tags, points }) {
  const { highway, maxspeed, motorroad, access, motor_vehicle: motor, tunnel } = tags;
  if (highway.startsWith('trunk') && !(Number(maxspeed) <= 60)) return 'fast trunk road, or without a limit in the map';
  if (motorroad === 'yes') return 'motor road';
  if ([access, motor].some((v) => v === 'no' || v === 'private')) return 'no public access';
  if (tunnel && tunnel !== 'building_passage' && lengthOf(points) > 90) return 'tunnel longer than 90 m';
  return '';
}

export const lengthOf = (points) => points.reduce((sum, p, k) => (k ? sum + Math.hypot(p.x - points[k - 1].x, p.z - points[k - 1].z) : 0), 0);

/** Finds the lines near a place without asking all of them */
export class Lines {
  cells = new Map();
  constructor(size = 50) {
    this.size = size;
  }
  add(item, points) {
    const { size, cells } = this;
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      for (let i = Math.floor(Math.min(a.x, b.x) / size); i <= Math.floor(Math.max(a.x, b.x) / size); i++)
        for (let j = Math.floor(Math.min(a.z, b.z) / size); j <= Math.floor(Math.max(a.z, b.z) / size); j++) {
          const key = `${i}_${j}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push([item, a, b]);
        }
    }
  }
  /** Each piece near the place: metres to it, and its direction. A long piece may come more than once. */
  *near(p, radius) {
    const { size, cells } = this;
    for (let i = Math.floor((p.x - radius) / size); i <= Math.floor((p.x + radius) / size); i++)
      for (let j = Math.floor((p.z - radius) / size); j <= Math.floor((p.z + radius) / size); j++)
        for (const [item, a, b] of cells.get(`${i}_${j}`) ?? []) {
          const [dx, dz] = [b.x - a.x, b.z - a.z];
          const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1e-9)));
          const far = Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
          if (far <= radius) yield { item, far, heading: Math.atan2(dx, -dz) };
        }
  }
}

/** The program itself, for a tool. It has its own cache: a running development server keeps the usual one. */
export async function withGame(use) {
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error',
    optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-tools',
  });
  try {
    return await use(await server.ssrLoadModule('/src/core/town/index.ts'), server);
  } finally {
    await server.close();
  }
}

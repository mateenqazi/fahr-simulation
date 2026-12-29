// Checks the size of the finished website against fixed limits: npm run build && node tools/budget.mjs
// Sizes are those after gzip, as a usual server sends them. Pictures, films, models and packed maps are already small.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = process.argv[2] ?? 'dist';
const KB = 1000;
const sent = (file) => (/\.(js|css|html|json)$/.test(file) ? gzipSync(readFileSync(join(dist, file))).length : statSync(join(dist, file)).size);
const html = readFileSync(join(dist, 'index.html'), 'utf8');

/** A script with everything that it loads at once; what it asks for later (`import()`) does not count. */
function withImports(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const [, name] of readFileSync(join(dist, file), 'utf8').matchAll(/(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g)) withImports(`assets/${name}`, seen);
  return seen;
}
const own = (pattern) => [...html.matchAll(pattern)].map(([, name]) => name.replace(/^.*?(assets\/|start\/)/, '$1'));
const chunk = (start) => readdirSync(join(dist, 'assets')).filter((n) => n.startsWith(start) && n.endsWith('.js')).map((n) => `assets/${n}`);

const first = new Set(own(/<script[^>]+src="([^"]+)"/g).flatMap((f) => [...withImports(f)]));
const landing = ['index.html', ...first, ...own(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g), 'start/day-1.webp', 'maps/frankfurt/districts.json.gz'];
const simulator = new Set([...chunk('simulator-'), ...chunk('View-'), ...chunk('Game-')].flatMap((f) => [...withImports(f)]));
for (const f of first) simulator.delete(f);
const map = ['streets', 'land', 'places', 'details', 'life', 'houses', 'fords', 'roads', 'buslanes', 'access', 'names', 'objects', 'terrain'].map((n) => `maps/frankfurt/${n}.json.gz`);

const all = [
  { name: 'First page, everything', files: landing, most: 200 * KB },
  { name: 'First page, scripts', files: [...first], most: 25 * KB },
  { name: 'German texts', files: chunk('de-'), most: 30 * KB },
  { name: 'Quiz', files: chunk('LearnPage-'), most: 20 * KB },
  { name: 'Simulator, scripts', files: [...simulator], most: 720 * KB },
  { name: 'Map before the first drive', files: map, most: 3000 * KB },
].map((b) => ({ ...b, size: b.files.reduce((sum, f) => sum + sent(f), 0), lost: b.files.filter((f) => !existsSync(join(dist, f))) }));

const whole = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).reduce((sum, f) => sum + statSync(join(f.parentPath, f.name)).size, 0);
all.push({ name: 'The whole website on disk', files: ['.'], size: whole, most: 54_000 * KB });

let failed = false;
for (const { name, size, most, files } of all) {
  const isOver = size > most || !files.length;
  failed ||= isOver;
  console.log(`${isOver ? 'OVER' : 'ok  '} ${name.padEnd(28)} ${(size / KB).toFixed(1).padStart(8)} of ${most / KB} kB, ${files.length} files`);
}
// The engine must never slip into the first page.
const heavy = [...first].filter((f) => /WebGPURenderer|three\.module/.test(readFileSync(join(dist, f), 'utf8')));
if (heavy.length) {
  failed = true;
  console.log(`OVER The 3D engine is in the first page: ${heavy.join(', ')}`);
}
process.exit(failed ? 1 : 0);

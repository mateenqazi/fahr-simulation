// Makes the hills of the game from the digital terrain model of Hesse (DGM1), a GeoTIFF with one height for each square metre:
//   node tools/importTerrain.mjs data/city/terrain/nibelungenplatz.tif public/maps/frankfurt
// The file comes from the coverage service of the state, for example for 2 by 2 km around the Nibelungenplatz:
//   https://inspire-hessen.de/raster/dgm1/ows?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=he_dgm1
//     &SUBSET=E(477020,479020)&SUBSET=N(5552140,5554140)&FORMAT=image/tiff
import { readFileSync, writeFileSync } from 'node:fs';
import { readTerrain } from './geotiff.mjs';
import { utmOf } from './utm.mjs';

const [, , from, to] = process.argv;
/** The Nibelungenplatz in metres of the game */
const MIDDLE = { x: 2110, z: -1290 };
/** Metres between two heights in the game, and the radius over which the measured ones are averaged: kerbs and steps are too small for this model anyway. */
const CELL = 10, SOFT = 9;
/** Real up to the first radius, flat from the second one on */
const INNER = 500, OUTER = 980;

const map = readTerrain(from);
/** A soft mean around a place */
function mean(p) {
  const { east, north } = utmOf(p);
  const [column, row] = [(east - map.east) / map.step - 0.5, (map.north - north) / map.step - 0.5];
  let [sum, weight] = [0, 0];
  const reach = Math.ceil(2.5 * SOFT);
  for (let j = Math.round(row) - reach; j <= Math.round(row) + reach; j++)
    for (let i = Math.round(column) - reach; i <= Math.round(column) + reach; i++) {
      const h = map.at(i, j);
      if (h === null) continue;
      const w = Math.exp(-((i - column) ** 2 + (j - row) ** 2) / (2 * SOFT ** 2));
      sum += h * w;
      weight += w;
    }
  if (!weight) throw new Error(`No height at ${p.x}, ${p.z}`);
  return sum / weight;
}
const exact = (p) => {
  const { east, north } = utmOf(p);
  return map.at(Math.floor((east - map.east) / map.step), Math.floor((map.north - north) / map.step));
};

const count = (2 * OUTER) / CELL + 1;
const [x, z] = [MIDDLE.x - OUTER, MIDDLE.z - OUTER];
const share = (r) => {
  const t = Math.min(1, Math.max(0, (OUTER - r) / (OUTER - INNER)));
  return t * t * (3 - 2 * t);
};
const away = (p) => Math.hypot(p.x - MIDDLE.x, p.z - MIDDLE.z);
const nodes = Array.from({ length: count * count }, (_, n) => ({ x: x + (n % count) * CELL, z: z + Math.floor(n / count) * CELL }));
const real = nodes.map((p) => (away(p) < OUTER ? mean(p) : null));
// The flat city lies in the middle between the highest and the lowest place of the transition, so that its slopes are the least steep.
const edge = real.filter((h, n) => h !== null && away(nodes[n]) > (INNER + OUTER) / 2);
const base = Math.round((Math.min(...edge) + Math.max(...edge)) / 2);
const heights = nodes.map((p, n) => (real[n] === null ? 0 : Math.round((real[n] - base) * share(away(p)) * 100)));
writeFileSync(`${to}/terrain.json`, JSON.stringify({
  source: 'Digitales Geländemodell DGM1, Hessische Verwaltung für Bodenmanagement und Geoinformation', licence: 'Datenlizenz Deutschland - Zero - Version 2.0',
  base, x, z, cell: CELL, count, inner: INNER, outer: OUTER, heights,
}) + '\n');

// How well do the triangles of the game fit the measured heights?
const at = (p) => {
  const [u, v] = [(p.x - x) / CELL, (p.z - z) / CELL], [i, j] = [Math.floor(u), Math.floor(v)], [a, b] = [u - i, v - j];
  const h = (k, n) => heights[(j + n) * count + i + k] / 100;
  return a + b < 1 ? h(0, 0) + (h(1, 0) - h(0, 0)) * a + (h(0, 1) - h(0, 0)) * b : h(1, 1) + (h(0, 1) - h(1, 1)) * (1 - a) + (h(1, 0) - h(1, 1)) * (1 - b);
};
const { junctions, roads } = JSON.parse(readFileSync(`${to}/streets.json`, 'utf8'));
const errors = [], slopes = { real: [], fade: [] };
for (const road of roads) {
  const line = [junctions[road.from], ...(road.via ?? []), junctions[road.to]];
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]], long = Math.hypot(b.x - a.x, b.z - a.z);
    for (let s = 0; s + 10 <= long; s += 10) {
      const [p, q] = [s, s + 10].map((m) => ({ x: a.x + ((b.x - a.x) * m) / long, z: a.z + ((b.z - a.z) * m) / long }));
      const r = away(p);
      if (r > OUTER - 15) continue;
      slopes[r < INNER ? 'real' : 'fade'].push(Math.abs(at(q) - at(p)) * 10);
      if (r < INNER - 10) errors.push(Math.abs(at(p) + base - exact(p)));
    }
  }
}
const part = (list, share) => { list.sort((a, b) => a - b); return Math.round(list[Math.min(list.length - 1, Math.floor(list.length * share))] * 100) / 100; };
console.log({ base, lowest: Math.min(...heights) / 100, highest: Math.max(...heights) / 100, count });
console.log(`on ${errors.length} places of roads: difference to the measured height median ${part(errors, 0.5)} m, 95 % ${part(errors, 0.95)} m, most ${part(errors, 1)} m`);
for (const [name, list] of Object.entries(slopes)) console.log(`slope of roads, ${name}: median ${part(list, 0.5)} %, 95 % ${part(list, 0.95)} %, most ${part(list, 1)} %`);
let crease = 0;
for (let n = 1; n < heights.length - 1; n++) if (n % count && (n + 1) % count) crease = Math.max(crease, Math.abs(heights[n - 1] + heights[n + 1] - 2 * heights[n]) / 1000);
console.log('largest bend between two cells', crease);

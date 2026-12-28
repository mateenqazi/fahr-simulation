// Compares the finished map with its source and writes the report docs/ACCURACY.md; it changes nothing else:
//   node --max-old-space-size=1500 tools/accuracy.mjs data/city public/maps/frankfurt [docs/ACCURACY.md]
// Without the last word it only prints the numbers. It says how well the import has kept OpenStreetMap, and nothing about
// how well OpenStreetMap fits the real streets: that needs a survey. Run it after each import and compare the numbers.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ORIGIN, place } from './coordinates.mjs';
import { eachElement, Lines, readJson, reasonOut, wayOf, withGame } from './sourceWays.mjs';

const [, , from, to, target] = process.argv;
if (!to) throw new Error('Usage: node tools/accuracy.mjs <source folder> <map folder> [report.md]');
const RAD = Math.PI / 180;

/** Metres between two places on the WGS84 ellipsoid (formula of Vincenty) */
function geodesic(p, q, A = 6378137, F = 1 / 298.257223563) {
  if (p.lat === q.lat && p.lon === q.lon) return 0;
  const B = A * (1 - F);
  const L = (q.lon - p.lon) * RAD;
  const [u, v] = [p, q].map((e) => Math.atan((1 - F) * Math.tan(e.lat * RAD)));
  const [s1, c1, s2, c2] = [Math.sin(u), Math.cos(u), Math.sin(v), Math.cos(v)];
  let [l, sinS, cosS, S, cos2A, cosM] = [L, 0, 0, 0, 0, 0];
  for (let i = 0; i < 100; i++) {
    sinS = Math.hypot(c2 * Math.sin(l), c1 * s2 - s1 * c2 * Math.cos(l));
    cosS = s1 * s2 + c1 * c2 * Math.cos(l);
    S = Math.atan2(sinS, cosS);
    const sinA = (c1 * c2 * Math.sin(l)) / sinS;
    cos2A = 1 - sinA * sinA;
    cosM = cos2A ? cosS - (2 * s1 * s2) / cos2A : 0;
    const C = (F / 16) * cos2A * (4 + F * (4 - 3 * cos2A));
    const old = l;
    l = L + (1 - C) * F * sinA * (S + C * sinS * (cosM + C * cosS * (2 * cosM * cosM - 1)));
    if (Math.abs(l - old) < 1e-13) break;
  }
  const w = (cos2A * (A * A - B * B)) / (B * B);
  const a = 1 + (w / 16384) * (4096 + w * (-768 + w * (320 - 175 * w)));
  const b = (w / 1024) * (256 + w * (-128 + w * (74 - 47 * w)));
  return B * a * (S - b * sinS * (cosM + (b / 4) * (cosS * (2 * cosM * cosM - 1) - (b / 6) * cosM * (4 * sinS * sinS - 3) * (4 * cosM * cosM - 3))));
}

const statistics = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  const at = (share) => +(sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? NaN).toFixed(2);
  return { samples: sorted.length, median: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
};

/** The largest error of a length, in millionths, over pairs of junctions that are far apart: the plane has the same scale everywhere */
function scaleError(nodes) {
  const one = place({ lat: ORIGIN.lat - 1, lon: ORIGIN.lon + 1 });
  const back = ({ x, z }) => ({ lat: ORIGIN.lat - z / one.z, lon: ORIGIN.lon + x / one.x });
  let most = 0;
  nodes.forEach((n, i) => {
    const m = nodes[(i * 7919 + 13) % nodes.length];
    const flat = Math.hypot(n.x - m.x, n.z - m.z);
    if (flat > 500) most = Math.max(most, Math.abs(flat / geodesic(back(n), back(m)) - 1) * 1e6);
  });
  return Math.round(most);
}

/** Every 10 metres of each road: how far away is the nearest original street, and does it have this name? */
function compareRoads(roads, source, nameAt) {
  const far = [];
  const worst = [];
  const wrong = { roads: new Set(), before: 0, metres: 0, list: [] };
  for (const road of roads) {
    let most = null;
    let [mistaken, sample] = [0, null];
    for (let s = 5; s < road.path.length; s += 10) {
      const p = road.path.pose(s);
      const names = [road.name, nameAt(road, s)];
      let [best, along, name] = [Infinity, Infinity, ''];
      const own = [Infinity, Infinity];
      for (const { item, far: d, heading } of source.near(p, 60)) {
        names.forEach((n, k) => { if (item.tags.name === n) own[k] = Math.min(own[k], d); });
        best = Math.min(best, d);
        if (d < along && Math.abs(Math.sin(heading - p.heading)) < 0.5) [along, name] = [d, item.tags.name];
      }
      if (best === Infinity) continue;
      far.push(best);
      const isWrong = names.map((n, k) => !!n && !!name && name !== n && along < 8 && own[k] > 25);
      if (isWrong[0]) wrong.before += 10;
      if (isWrong[1]) [mistaken, sample] = [mistaken + 10, { real: name, named: names[1] }];
      if (!most || best > most.metres) most = { road: road.id, name: names[1], metres: +best.toFixed(1), x: Math.round(p.x), z: Math.round(p.z) };
    }
    if (most) worst.push(most);
    if (mistaken) {
      wrong.roads.add(road.id);
      wrong.metres += mistaken;
      wrong.list.push({ road: road.id, metres: mistaken, ...sample });
    }
  }
  return {
    distance: statistics(far),
    worst: worst.sort((a, b) => b.metres - a.metres).slice(0, 10),
    names: { metresBefore: wrong.before, metres: wrong.metres, roads: wrong.roads.size, worst: wrong.list.sort((a, b) => b.metres - a.metres).slice(0, 5) },
  };
}

/** Which part of the original streets has a road of the game beside it, with the same name or without one? */
function coverageOf(ways, game, hasName) {
  const classes = {};
  const left = {};
  for (const way of ways) {
    const { tags, points } = way;
    const c = (classes[tags.highway] ??= { km: 0, leftOut: 0, covered: 0 });
    const reason = reasonOut(way);
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      const long = Math.hypot(b.x - a.x, b.z - a.z) / 1000;
      c.km += long;
      if (reason) {
        c.leftOut += long;
        left[reason] = (left[reason] ?? 0) + long;
        continue;
      }
      const heading = Math.atan2(b.x - a.x, a.z - b.z);
      const steps = Math.ceil(long * 100) || 1;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        for (const { item, heading: h } of game.near(p, 25))
          if (Math.abs(Math.sin(h - heading)) < 0.6 && (!tags.name || hasName(item, tags.name))) {
            c.covered += long / steps;
            break;
          }
      }
    }
  }
  return { classes, left };
}

const ways = new Map();
const buildings = new Set();
const date = eachElement(from, (e) => {
  const way = wayOf(e);
  if (way) ways.set(way.id, way);
  if (e.tags?.building) buildings.add(e.type + e.id);
});
const streets = readJson(`${to}/streets.json`);
const report = await withGame(({ Network, nameAt, namesOf, setStreetNames }) => {
  const { roads, nodes } = new Network(streets.junctions, streets.roads, streets.restrictions);
  setStreetNames(readJson(`${to}/names.json`), roads);
  const [source, game] = [new Lines(), new Lines()];
  for (const way of ways.values()) if (!reasonOut(way)) source.add(way, way.points);
  for (const road of roads) game.add(road, road.path.points);
  const { classes, left } = coverageOf(ways.values(), game, (road, name) => namesOf(road).some((s) => !s.name || s.name === name));
  return {
    source: date, scaleErrorPpm: scaleError(nodes),
    roads: { count: roads.length, km: +(roads.reduce((sum, r) => sum + r.path.length, 0) / 1000).toFixed(1), oneWay: roads.filter((r) => r.oneway).length, junctions: nodes.filter((n) => n.arms.length > 2).length, ...compareRoads(roads, source, nameAt) },
    classes, left,
    buildings: { source: buildings.size, game: streets.squares.reduce((sum, key) => sum + readJson(`${to}/${key}.json`).blocks.length, 0) },
  };
});

const whole = (n) => Math.round(n).toLocaleString('en');
const share = (a, b) => (b ? `${((100 * a) / b).toFixed(1)} %` : '-');
function markdown({ source, scaleErrorPpm, roads, classes, left, buildings: b }) {
  const { distance: d, names: n } = roads;
  const rows = Object.entries(classes).sort((p, q) => q[1].km - p[1].km);
  const sum = rows.reduce((s, [, c]) => ({ km: s.km + c.km, leftOut: s.leftOut + c.leftOut, covered: s.covered + c.covered }), { km: 0, leftOut: 0, covered: 0 });
  const line = (name, c) => `| ${name} | ${c.km.toFixed(1)} | ${c.leftOut.toFixed(1)} | ${c.covered.toFixed(1)} | ${share(c.covered, c.km - c.leftOut)} |`;
  return `# How well does the map fit its source?

Measured on ${new Date().toISOString().slice(0, 10)} with \`tools/accuracy.mjs\`; OpenStreetMap of ${source}. Do not edit this file, run the tool again.

**The reference is OpenStreetMap and not a survey.** The numbers say how much the import has changed the data. They do not say how far
the data itself is from the real streets.

## Roads

- ${whole(roads.count)} roads with ${whole(roads.km)} km, one line for an avenue with two sides; ${whole(roads.oneWay)} are one-way streets. ${whole(roads.junctions)} junctions with three streets or more.
- Distance of the centre line to the nearest original street, every 10 m (${whole(d.samples)} places): median ${d.median} m, 95 % below ${d.p95} m, 99 % below ${d.p99} m, at most ${d.max} m. An avenue lies in the middle of its two sides, and close junctions were made into one: most of the larger distances come from there.
- Street names: on ${(n.metres / 1000).toFixed(1)} km (${n.roads} roads) the name is not the one of the street beside it. Without \`names.json\` it would be ${(n.metresBefore / 1000).toFixed(1)} km.
- Scale: lengths are at most ${whole(scaleErrorPpm)} millionths wrong, because the map is a plane.

| Farthest from the source | Road | m | x, z |
|---|---|---|---|
${roads.worst.map((w) => `| ${w.name || '(no name)'} | ${w.road} | ${w.metres} | ${w.x}, ${w.z} |`).join('\n')}

## Coverage

"Covered" means: a road of the game with the same name, or without one, within 25 m and nearly parallel. Motorways, living streets,
service roads and pedestrian streets are not in the source files, so nothing is known about them here.

| Class | Source, km | Left out by rule | Covered | Share of the rest |
|---|---|---|---|---|
${rows.map(([name, c]) => line(name, c)).join('\n')}
${line('**all**', sum)}

Left out by rule: ${Object.entries(left).sort((p, q) => q[1] - p[1]).map(([reason, km]) => `${reason} ${km.toFixed(1)} km`).join(', ')}.

## Buildings

${whole(b.game)} of ${whole(b.source)} outlines are in the game (${share(b.game, b.source)}). Very small ones, some kinds, and those that a simplified road would touch are missing.
`;
}
if (target) {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, markdown(report));
}
console.log(JSON.stringify(report, null, 1));

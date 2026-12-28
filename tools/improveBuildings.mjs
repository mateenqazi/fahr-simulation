// Brings the buildings of a finished map up to the rules in buildings.mjs and architecture.mjs, without a new import of the roads:
//   node tools/improveBuildings.mjs data/city public/maps/frankfurt
// The buildings keep their order, because other files count them; those that were missing come at the end of their square.
// Roads and their numbers are not touched. A second run changes nothing. With --measure, it only compares the estimated heights with the survey.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { architecture, surveyIndex } from './architecture.mjs';
import { area, blockIndex, fit, groupOf, heightOf, INNER, matcher, readSource, rowOf, wayFinder, WALLS } from './buildings.mjs';
import { partsOf, writeHouses } from './houseTypes.mjs';

const [, , from, to, option] = process.argv;
const read = (name) => JSON.parse(readFileSync(`${to}/${name}.json`, 'utf8'));
const source = readSource(from);
const parts = partsOf(from);
const partAt = (p) => parts.names[parts.at(p)] ?? '';

if (option === '--measure') {
  measure();
  process.exit();
}

const streets = read('streets');
const size = streets.square;
const squareOf = (p) => `${Math.floor(p.x / size)}_${Math.floor(p.z / size)}`;
const files = new Map(streets.squares.map((key) => [key, read(key)]));
const match = matcher(source.outlines);
const details = architecture(from);
const there = blockIndex();
const known = new Set();
const count = { before: 0, unmatched: 0, higher: 0, lower: 0, added: 0, whole: 0, cut: 0, left: 0, trees: 0, addedArea: 0 };
const cornersOf = ([, , , ...list]) => Array.from({ length: list.length / 2 }, (_, k) => ({ x: list[2 * k] / 10, z: list[2 * k + 1] / 10 }));

for (const [key, { blocks }] of files) blocks.forEach((block, n) => {
  count.before++;
  const corners = cornersOf(block);
  there.add(corners);
  const outline = match(block);
  if (!outline) {
    count.unmatched++;
    const entry = streets.architecture[key]?.[n];
    if (entry) (details.details[key] ??= {})[n] = entry;
    return;
  }
  known.add(outline);
  const { kind, height } = heightOf(outline.element.tags, outline.size, partAt(corners[0]));
  if (height > block[1] + 2) count.higher++;
  if (height < block[1] - 2) count.lower++;
  [block[0], block[1]] = [kind, height];
  details.add(key, n, block, outline.element, outline.shape, outline.size);
});

// ---------- the missing ones, the largest first
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
const { Network } = await server.ssrLoadModule('/src/core/town/index.ts');
const wayAt = wayFinder(new Network(streets.junctions, streets.roads, streets.restrictions), read('details'));
await server.close();
for (const [key, corners, block, outline] of addMissing(source.outlines.filter((o) => !known.has(o)))) {
  if (!files.has(key)) {
    files.set(key, { blocks: [], trees: [] });
    streets.squares.push(key);
  }
  const { blocks } = files.get(key);
  blocks.push(block);
  details.add(key, blocks.length - 1, block, outline.element, outline.shape, outline.size);
  count.added++;
  const share = area(corners) / outline.size;
  count[share > 0.98 ? 'whole' : 'cut']++;
  count.addedArea += area(corners);
}

function* addMissing(outlines) {
  for (const outline of [...outlines].sort((a, b) => b.size - a.size || a.element.id - b.element.id)) {
    const corners = fit(outline, wayAt, there.near);
    if (!corners) {
      if (outline.size >= 45) count.left++;
      continue;
    }
    there.add(corners);
    yield [squareOf(corners[0]), corners, rowOf(heightOf(outline.element.tags, outline.size, partAt(corners[0])), outline.element.id, corners), outline];
  }
}

streets.architecture = details.details;
// The towers keep their order; new ones come at the end.
const same = (a) => JSON.stringify(a.slice(3));
const towers = new Map(details.skyline.map((t) => [same(t), t]));
const old = streets.skyline.map((t) => towers.get(same(t)) ?? t);
const olds = new Set(streets.skyline.map(same));
streets.skyline = [...old, ...details.skyline.filter((t) => !olds.has(same(t)))];
console.log({ ...count, addedArea: Math.round(count.addedArea), towers: streets.skyline.length, newTowers: streets.skyline.length - old.length }, details.report());
for (const [key, file] of files) writeFileSync(`${to}/${key}.json`, JSON.stringify(file));
writeFileSync(`${to}/streets.json`, JSON.stringify(streets));
await writeHouses(from, to, source, match);

// ---------- how far the estimates are from the survey
/** The walls of every measured building without a mapped height, against the old rule, the table, and a table without the building's own district */
function measure() {
  const find = surveyIndex(`${from}/layers/frankfurt-heights.json`);
  const rows = source.outlines.flatMap(({ element: { tags }, shape, size }) => {
    const { kind, from: how } = heightOf(tags, size, '');
    const record = how === 'e' && kind !== 's' && find(shape, size);
    if (!record || record[5] >= 65 || record[5] <= 3 || record[6] >= 13) return [];
    return [{ tags, size, kind, part: partAt(shape[0]), walls: record[5] - record[6] }];
  });
  const none = Object.fromEntries(Object.entries(WALLS).map(([row, both]) => [row, Object.fromEntries(Object.entries(both).map(([k, list]) => [k, list.map(() => null)]))]));
  const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
  /** The same table as WALLS, made only from these buildings */
  const tableFrom = (list) => {
    const lists = new Map();
    for (const r of list) {
      const group = groupOf(r.tags, r.size, r.part);
      if (group && (WALLS[group[0]][group[1]][group[2]] ?? null) !== null) lists.set(group.join(), [...(lists.get(group.join()) ?? []), r.walls]);
    }
    const table = structuredClone(none);
    for (const [group, values] of lists) {
      const [row, where, k] = group.split(',');
      if (values.length >= 8) table[row][where][k] = median(values);
    }
    return table;
  };
  const without = new Map([...new Set(rows.map((r) => r.part))].map((part) => [part, tableFrom(rows.filter((r) => r.part !== part))]));
  const report = (name, tableOf) => {
    for (const [who, list] of [['all', rows.filter((r) => r.kind === 'o')], ['inner', rows.filter((r) => r.kind === 'o' && INNER.has(r.part))], ['outer', rows.filter((r) => r.kind === 'o' && !INNER.has(r.part))], ['large and public', rows.filter((r) => r.kind === 'm')]]) {
      const errors = list.map((r) => heightOf(r.tags, r.size, r.part, tableOf(r)).height - r.walls);
      const far = errors.map(Math.abs);
      console.log(name.padEnd(28), who.padEnd(17), 'n', list.length, 'mean error', (far.reduce((a, b) => a + b, 0) / far.length).toFixed(2), 'median', median([...far]).toFixed(2),
        'bias', median([...errors]).toFixed(2), 'more than 4 m wrong', `${((100 * far.filter((e) => e > 4).length) / far.length).toFixed(1)} %`);
    }
  };
  report('old rule', () => none);
  console.log('medians of the survey:', JSON.stringify(tableFrom(rows)), 'halls', rows.filter((r) => groupOf(r.tags, r.size, r.part)?.[0] === 'halls').length, 'offices', rows.filter((r) => groupOf(r.tags, r.size, r.part)?.join().startsWith('offices,inner')).length);
  report('table', () => WALLS);
  report('without the own district', (r) => without.get(r.part));
}

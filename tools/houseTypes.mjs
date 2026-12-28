// What each building is used for and in which part of the city it stands:
//   node tools/houseTypes.mjs data/city public/maps/frankfurt
// It belongs to the finished map: run it after importCity.mjs. The numbers of the buildings stay as they are.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { place } from './coordinates.mjs';

/** One letter for each building; `-` where the source only says that it is a building */
export const LETTERS = {
  a: ['apartments', 'residential', 'dormitory'], h: ['house', 'detached', 'semidetached_house', 'bungalow', 'villa'], t: ['terrace'],
  o: ['office', 'commercial', 'government', 'bank'], r: ['retail', 'supermarket', 'kiosk', 'mall'], i: ['industrial', 'warehouse', 'manufacture', 'hangar', 'service'],
  s: ['school', 'kindergarten', 'university', 'college', 'hospital', 'public', 'civic'],
};
const letterOf = new Map(Object.entries(LETTERS).flatMap(([letter, kinds]) => kinds.map((k) => [k, letter])));
/** These parts of the city are only on the level above. */
const ON_LEVEL_9 = new Set(['Bergen-Enkheim', 'Kalbach-Riedberg', 'Nieder-Erlenbach', 'Nieder-Eschbach', 'Harheim']);

const round = (p) => [Math.round(p.x * 10), Math.round(p.z * 10)];
function contains(edges, x, z) {
  let inside = false;
  for (const [a, b] of edges) if (a.z > z !== b.z > z && x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)) inside = !inside;
  return inside;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , from, to] = process.argv;
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const districts = read(`${from}/layers/areas.json`).elements.filter(({ tags }) => tags.admin_level === (ON_LEVEL_9.has(tags.name) ? '9' : '10')).map(({ tags, members }) => {
    const edges = members.filter((m) => m.role === 'outer' || m.role === 'inner').flatMap((m) => m.geometry.map(place).flatMap((p, k, line) => (k ? [[line[k - 1], p]] : [])));
    const zs = edges.flat().map((p) => p.z), xs = edges.flat().map((p) => p.x);
    return { name: tags.name, edges, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] };
  });
  // The importer keeps the last three digits of the number of each building, and its corners.
  const byCorner = new Map();
  const seen = new Set();
  for (const file of readdirSync(from).filter((f) => f.endsWith('.json')))
    for (const e of read(`${from}/${file}`).elements) {
      if (!e.tags?.building || seen.has(e.type + e.id)) continue;
      seen.add(e.type + e.id);
      const lines = e.type === 'way' ? [e.geometry] : (e.members ?? []).filter((m) => m.role === 'outer').map((m) => m.geometry);
      for (const line of lines) for (const p of line ?? []) if (p) {
        const key = `${e.id % 1000} ${round(place(p))}`;
        byCorner.set(key, e.tags);
      }
    }
  const { squares, square, roads, junctions } = read(`${to}/streets.json`);
  // The Europaviertel is no district of its own: it is what stands along the Europa-Allee.
  const avenue = roads.filter((r) => r.name === 'Europa-Allee').flatMap((r) => {
    const line = [junctions[r.from], ...(r.via ?? []), junctions[r.to]];
    return line.slice(1).map((p, k) => [line[k], p]);
  });
  const isNew = (x, z) => avenue.some(([a, b]) => {
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(a.x + dx * t - x, a.z + dz * t - z) < 150;
  });
  const result = { districts: [...districts.map((d) => d.name), 'Europaviertel'], squares: {} };
  const count = { found: 0, missing: 0, outside: 0 };
  const types = {};
  for (const key of squares) {
    const { blocks } = read(`${to}/${key}.json`);
    let uses = '';
    const parts = [];
    for (const [, , style, ...outline] of blocks) {
      let tags;
      for (let k = 0; k < outline.length && !tags; k += 2)
        for (const dx of [0, -1, 1]) for (const dz of [0, -1, 1]) tags ??= byCorner.get(`${style} ${[outline[k] + dx, outline[k + 1] + dz]}`);
      count[tags ? 'found' : 'missing']++;
      const letter = letterOf.get(tags?.building) ?? '-';
      types[letter] = (types[letter] ?? 0) + 1;
      uses += letter;
      const [x, z] = [outline[0] / 10, outline[1] / 10];
      const at = isNew(x, z) ? districts.length : districts.findIndex(({ box, edges }) => x >= box[0] && x <= box[1] && z >= box[2] && z <= box[3] && contains(edges, x, z));
      if (at < 0) count.outside++;
      parts.push(at);
    }
    // Most squares lie in one part of the city: then one number is enough.
    if (blocks.length) result.squares[key] = [uses, ...(new Set(parts).size === 1 ? [parts[0]] : parts)];
  }
  writeFileSync(`${to}/houses.json`, JSON.stringify(result) + '\n');
  console.log(square, count, types);
}

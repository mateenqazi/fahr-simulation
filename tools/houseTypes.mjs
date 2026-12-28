// What each building is used for, in which part of the city it stands, how its height is known and where its door is:
//   node tools/houseTypes.mjs data/city public/maps/frankfurt
// It belongs to the finished map: run it after importCity.mjs. The numbers of the buildings stay as they are.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { matcher, readSource } from './buildings.mjs';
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
/**
 * Streets in the middle of the old villages and of old Höchst. The streets named Alt-Praunheim, Alt-Griesheim and so on are found by their name.
 * It is a list by hand from the street names, not from the dates of the houses.
 */
const OLD_STREETS = new Set(['Kalbacher Hauptstraße', 'Am Weißen Berg', 'Am Brunnengarten', 'Bolongarostraße', 'Höchster Schloßplatz', 'Schloßplatz', 'Allmeygang', 'Burggraben',
  'Kronengasse', 'Wed', 'Antoniterstraße', 'Melchiorstraße', 'Rosengasse']);
const isOld = (street = '') => /^Alt-/.test(street) || OLD_STREETS.has(street);
/** A barn or shed without an address belongs to the old house that stands so many metres beside it. */
const YARD = 30;
/** A wall looks to its street from not farther away than this. */
const TO_STREET = 120;
/** Metres of the shortest wall with a door */
const DOOR_WALL = 4;
/** As in heightSourceOf of src/core/town/houses.ts: the source of the height, and the storeys in the roof (not known, 0, 1, 2 or more) */
const SOURCES = ['survey', 'tagged', 'levels', 'estimated'];
const LETTER = 'abcdefghijklmnop';
/** The number of a wall as one character */
const WALL = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

function contains(edges, x, z) {
  let inside = false;
  for (const [a, b] of edges) if (a.z > z !== b.z > z && x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)) inside = !inside;
  return inside;
}

/** The 46 parts of Frankfurt, and a function that finds the number of the one around a place, or -1 */
export function partsOf(from) {
  const districts = JSON.parse(readFileSync(`${from}/layers/areas.json`, 'utf8')).elements.filter(({ tags }) => tags.admin_level === (ON_LEVEL_9.has(tags.name) ? '9' : '10')).map(({ tags, members }) => {
    const edges = members.filter((m) => m.role === 'outer' || m.role === 'inner').flatMap((m) => m.geometry.map(place).flatMap((p, k, line) => (k ? [[line[k - 1], p]] : [])));
    const zs = edges.flat().map((p) => p.z), xs = edges.flat().map((p) => p.x);
    return { name: tags.name, edges, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] };
  });
  return { names: districts.map((d) => d.name), at: ({ x, z }) => districts.findIndex(({ box, edges }) => x >= box[0] && x <= box[1] && z >= box[2] && z <= box[3] && contains(edges, x, z)) };
}

/** Storeys in the roof: 0 for unknown, 1 for none, 2 for one and 3 for more */
const roofCode = (tags) => {
  const count = parseFloat(tags?.['roof:levels']);
  return Number.isFinite(count) && count >= 0 ? 1 + Math.min(2, Math.ceil(count)) : 0;
};

/** The wall of a house that looks to the street of its address; without such a street in the source, the longest free wall. */
function doorWall(sides, street, lines, town) {
  let best = null;
  sides.forEach((side, k) => {
    if (side.width < DOOR_WALL || !side.bays.length) return;
    const step = (out) => ({ x: side.from.x + (side.along.x * side.width) / 2 + side.out.x * out, z: side.from.z + (side.along.z * side.width) / 2 + side.out.z * out });
    const far = (p) => Math.min(...lines.map(([a, b]) => {
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
    }));
    const [a, b] = [far(step(0.6)), far(step(2.6))];
    if (a > TO_STREET || a - b < 0.8) return;
    // A short wall of a corner is a little nearer than the long one, but the door is not there.
    const score = a - Math.min(side.width, 12) * 0.4;
    if (!best || score < best.score) best = { k, score };
  });
  if (best) return best.k;
  // The usual rule of the game finds a wall to any near road. Only a house that it leaves without a door needs help.
  if (sides.some((s) => s.isFront)) return -1;
  const free = sides.map((side, k) => ({ side, k })).filter(({ side }) => side.width >= DOOR_WALL && side.bays.length).sort((a, b) => b.side.width - a.side.width);
  return free[0]?.k ?? -1;
}

export async function writeHouses(from, to, { outlines, streets: ways } = readSource(from), match = matcher(outlines)) {
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const parts = partsOf(from);
  const streets = read(`${to}/streets.json`);
  const { squares, square, roads, junctions, architecture = {} } = streets;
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
  const names = [...parts.names, 'Europaviertel', 'Alter Ortskern'];
  const files = new Map(squares.map((key) => [key, read(`${to}/${key}.json`)]));
  // First the houses with an address in an old street, then the barns and yards around them
  const found = new Map();
  const old = new Map();
  const cell = (x, z) => `${Math.floor(x / YARD)} ${Math.floor(z / YARD)}`;
  for (const [key, { blocks }] of files) blocks.forEach((block, n) => {
    const tags = match(block)?.element.tags;
    found.set(`${key} ${n}`, tags);
    if (!isOld(tags?.['addr:street'])) return;
    for (let k = 3; k < block.length; k += 2) {
      const at = cell(block[k] / 10, block[k + 1] / 10);
      old.set(at, [...(old.get(at) ?? []), [block[k] / 10, block[k + 1] / 10]]);
    }
  });
  const besideOld = (x, z) => [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => old.get(cell(x + i * YARD, z + j * YARD))?.some(([a, b]) => Math.hypot(a - x, b - z) < YARD)));

  /** The pieces of each street: those of the source, and those of the game, which may have moved */
  const lines = new Map();
  const put = (name, line) => { if (name) lines.set(name, [...(lines.get(name) ?? []), ...line.slice(1).map((p, k) => [line[k], p])]); };
  for (const { tags, geometry } of ways) put(tags.name, geometry.map(place));
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
  const [{ createCity }, { sidesOf }] = [await server.ssrLoadModule('/src/core/town/index.ts'), await server.ssrLoadModule('/src/render/town/blocks/plan.ts')];
  const town = createCity({ streets, land: [], square: async (key) => files.get(key) }, 'Altstadt');
  for (const { name, path } of town.network.roads) put(name, path.points);

  const result = { districts: names, squares: {} };
  const count = { found: 0, missing: 0, outside: 0, old: 0, fronts: 0, address: 0 };
  const [types, sources] = [{}, {}];
  const rows = new Map();
  // Square beside square, so that the neighbours are needed only once
  for (const key of [...squares].sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || Number(a.split('_')[1]) - Number(b.split('_')[1]))) {
    const { blocks } = files.get(key);
    if (!blocks.length) continue;
    let [uses, heights, doors] = ['', '', ''];
    const [i, j] = key.split('_').map(Number);
    await town.loadAround({ x: (i + 0.5) * square, z: (j + 0.5) * square }, square);
    const drawn = town.loaded.get(key).blocks;
    const list = blocks.map((block, n) => {
      const tags = found.get(`${key} ${n}`);
      count[tags ? 'found' : 'missing']++;
      const letter = letterOf.get(tags?.building) ?? '-';
      types[letter] = (types[letter] ?? 0) + 1;
      uses += letter;
      const source = parseFloat(tags?.height) ? 1 : architecture[key]?.[n]?.total ? 0 : parseFloat(tags?.['building:levels']) ? 2 : 3;
      sources[SOURCES[source]] = (sources[SOURCES[source]] ?? 0) + 1;
      heights += LETTER[source * 4 + roofCode(tags)];
      let wall = -1;
      if (tags?.['addr:housenumber'] && drawn[n].kind !== 'shed' && !drawn[n].tower) {
        const [p] = drawn[n].outline;
        const near = (lines.get(tags['addr:street']) ?? []).filter(([a, b]) => Math.min(a.x, b.x) < p.x + 200 && Math.max(a.x, b.x) > p.x - 200 && Math.min(a.z, b.z) < p.z + 200 && Math.max(a.z, b.z) > p.z - 200);
        wall = doorWall(sidesOf(drawn[n], town), tags['addr:street'], near, town);
        count.address++;
        if (wall >= 0) count.fronts++;
      }
      doors += WALL[wall] ?? '-';
      const [x, z] = [block[3] / 10, block[4] / 10];
      const part = parts.at({ x, z });
      if (part < 0) count.outside++;
      const street = tags?.['addr:street'];
      if (isOld(street) || (!street && besideOld(x, z))) {
        count.old++;
        return names.length - 1;
      }
      return isNew(x, z) ? names.length - 2 : part;
    });
    // Most squares lie in one part of the city: then one number is enough.
    rows.set(key, [uses, heights, doors, ...(new Set(list).size === 1 ? [list[0]] : list)]);
  }
  for (const key of squares) if (rows.has(key)) result.squares[key] = rows.get(key);
  writeFileSync(`${to}/houses.json`, JSON.stringify(result) + '\n');
  await server.close();
  console.log(square, count, types, sources);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await writeHouses(process.argv[2], process.argv[3]);

import { seeded } from '../random';
import type { Building } from './buildings';
import { HALF_ROAD, Network, type NodeDefinition, type RoadDefinition } from './network';
import { Town } from './Town';

// The practice town: a square of 4 x 4 junctions. Only this file knows that.
const SPACING = 100;
const COUNT = 4;
const SIZE = SPACING * (COUNT - 1);

/** Streets from north to south, beginning in the west, and from west to east, beginning in the north */
const NORTH_SOUTH = ['Gartenstraße', 'Bahnhofstraße', 'Hauptstraße', 'Parkallee'];
const WEST_EAST = ['Schillerstraße', 'Marktstraße', 'Goethestraße', 'Lindenweg'];

/** The number of the node in column i (to the east) and row j (to the south) */
const node = (i: number, j: number) => i * COUNT + j;
const isEdge = (k: number) => k === 0 || k === COUNT - 1;

function nodes(): NodeDefinition[] {
  const list: NodeDefinition[] = [];
  for (let i = 0; i < COUNT; i++)
    for (let j = 0; j < COUNT; j++) {
      const [northSouth, eastWest] = [[node(i, j - 1), node(i, j + 1)], [node(i - 1, j), node(i + 1, j)]];
      const middle = !isEdge(i) && !isEdge(j);
      // In the 30 zone, right comes before left. Elsewhere, the outer ring and the roads to the north have priority.
      const zone30 = !middle && (i === 0 || j === COUNT - 1);
      list.push({
        x: i * SPACING,
        z: j * SPACING,
        control: zone30 ? 'right' : middle && i === j ? 'light' : 'signs',
        priority: middle || i === COUNT - 1 ? northSouth : eastWest,
        first: northSouth,
        shift: (i + j) * 5,
        style: i + j * 2,
      });
    }
  return list;
}

/** The western and the southern road are 30 zones, everything else is 50 km/h. */
function roads(): RoadDefinition[] {
  const list: RoadDefinition[] = [];
  for (let line = 0; line < COUNT; line++)
    for (let part = 0; part < COUNT - 1; part++)
      list.push({ from: node(line, part), to: node(line, part + 1), limit: line === 0 ? 30 : 50, name: NORTH_SOUTH[line] });
  for (let line = 0; line < COUNT; line++)
    for (let part = 0; part < COUNT - 1; part++)
      list.push({ from: node(part, line), to: node(part + 1, line), limit: line === COUNT - 1 ? 30 : 50, name: WEST_EAST[line] });
  return list;
}

const northSouth = (line: number, part: number) => line * (COUNT - 1) + part;
const westEast = (line: number, part: number) => (COUNT + line) * (COUNT - 1) + part;

function buildings() {
  const random = seeded(7);
  const list: Building[] = [];
  const DEPTH = 11;
  const SETBACK = HALF_ROAD + 5;
  // One row of houses along a road. `line` is the middle of the road, `side` says on which side the row stands.
  const row = (alongX: boolean, line: number, side: 1 | -1, start: number, end: number) => {
    let at = start;
    while (end - at > 10) {
      let width = 12 + random() * 8;
      if (end - at - width < 11) width = Math.min(end - at, 22);
      const middle = at + width / 2;
      const off = line + side * (SETBACK + DEPTH / 2);
      const gap = random() < 0.25 ? 3 : 0;
      list.push({
        x: alongX ? middle : off,
        z: alongX ? off : middle,
        // The front looks to the road.
        heading: alongX ? (side > 0 ? 0 : Math.PI) : side > 0 ? -Math.PI / 2 : Math.PI / 2,
        width: width - gap,
        depth: DEPTH,
        height: 6.5 + Math.floor(random() * 3) * 3,
        style: Math.floor(random() * 1000),
      });
      at += width;
    }
  };
  for (let a = 0; a < COUNT - 1; a++)
    for (let b = 0; b < COUNT - 1; b++) {
      const x = a * SPACING;
      const z = b * SPACING;
      row(true, z, 1, x + 10, x + 90);
      row(true, z + SPACING, -1, x + 10, x + 90);
      row(false, x, 1, z + 24, z + 76);
      row(false, x + SPACING, -1, z + 24, z + 76);
    }
  row(true, 0, -1, -20, SIZE + 20);
  row(true, SIZE, 1, -20, SIZE + 20);
  row(false, 0, -1, 0, SIZE);
  row(false, SIZE, 1, 0, SIZE);
  return list;
}

export const PRACTICE_TOWN = new Town({
  name: 'Practice town',
  network: new Network(nodes(), roads()),
  buildings: buildings(),
  crossings: [
    northSouth(1, 0), northSouth(1, 1), northSouth(2, 2), northSouth(3, 1),
    westEast(0, 1), westEast(1, 2), westEast(2, 0), westEast(2, 1),
  ].map((road) => ({ road, along: SPACING / 2 })),
  start: { from: node(1, 3), to: node(1, 2), along: 20 },
});

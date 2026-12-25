import { FLEET, CAR_MODELS } from '../car';
import { seeded } from '../random';
import type { Block } from './buildings';
import map from './frankfurt.json';
import type { Point } from './geometry';
import { HALF_ROAD, Network, type NodeDefinition, type RoadDefinition } from './network';
import { Town, type ParkedCar } from './Town';

const KINDS: Record<string, Block['kind']> = { o: 'old', m: 'modern', s: 'shed' };

/** The files store x and z one after the other. */
const pairs = (list: readonly number[]): Point[] => Array.from({ length: list.length / 2 }, (_, k) => ({ x: list[2 * k], z: list[2 * k + 1] }));

/** Metres without parked cars before junctions and zebra crossings, as the law wants it, and the place for one car */
const FREE = { junction: 6, zebra: 8 };
const PLACE = 6.3;

/** Cars on both sides of the one-way streets, with gaps */
function parkCars(network: Network, zebras: readonly { road: number; along: number }[], keepFree: Point) {
  const random = seeded(60325);
  const cars: ParkedCar[] = [];
  for (const { id, oneway, path, links } of network.roads) {
    if (!oneway) continue;
    const [start, end] = [links[0].from.reach + FREE.junction, path.length - links[0].to.reach - FREE.junction];
    for (const side of [-1, 1])
      for (let s = start + PLACE / 2; s < end - PLACE / 2; s += PLACE) {
        const [there, which, shift] = [random(), random(), random()];
        const along = s + (shift - 0.5) * 0.7;
        if (there > 0.5 || zebras.some((z) => z.road === id && Math.abs(z.along - along) < FREE.zebra)) continue;
        // On bent streets, a car needs more room.
        if (path.bends.some((b) => Math.abs(b.at - along) < 4 && b.radius < 45)) continue;
        const model = FLEET[Math.floor(which * FLEET.length)];
        const size = CAR_MODELS[model];
        const place = path.beside(along, side * (HALF_ROAD - 0.12 - size.width / 2));
        if (Math.hypot(place.x - keepFree.x, place.z - keepFree.z) > 11) cars.push({ ...place, speed: 0, size, model });
      }
  }
  return cars;
}

function build() {
  const network = new Network(map.junctions as NodeDefinition[], map.roads as RoadDefinition[]);
  const crossings = map.crossings;
  // The longest straight street in which a drive can begin well: not closed, with a real junction at its end
  const start = network.links
    .filter((l) => !l.closed && l.path.points.length === 2 && l.arrival.control !== 'bend' && l.from.arms.length > 2 && l.path.length > 85 && l.path.length < 140)
    .sort((a, b) => Math.hypot(a.from.x, a.from.z) - Math.hypot(b.from.x, b.from.z))[0];
  const along = start.from.reach + 8;
  return new Town({
    name: 'Frankfurt Westend',
    credit: '© OpenStreetMap contributors',
    network,
    buildings: [],
    blocks: map.blocks.map((b) => ({ outline: pairs(b.o), height: b.h, kind: KINDS[b.k], style: b.s })),
    crossings,
    trees: pairs(map.trees),
    parked: parkCars(network, crossings, start.path.pose(along)),
    start: { from: start.from.id, to: start.to.id, along },
    cars: 26,
  });
}

/** A part of the real Frankfurt. tools/importMap.mjs makes the file from OpenStreetMap. */
export const FRANKFURT = build();

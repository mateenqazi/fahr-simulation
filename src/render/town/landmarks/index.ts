import type * as THREE from 'three/webgpu';
import { isInside, type Block, type Point, type Town } from '../../../core/town';
import { merged } from '../../geometry';
import type { Part } from '../part';
import { dom, fountain, nikolai, ostzeile, paulskirche, roemer, type Outlines } from './altstadt';
import { igFarben, stadium } from './campus';
import { eschenheimer, hauptwache, katharinen, oper } from './centre';
import { festhalle, hauptbahnhof, marketHall } from './halls';
import { Kit } from './kit';
import { landmarkMaterial } from './materials';
import { plazaMaterial, PLAZAS, plazaShape } from './plazas';
import { dreikoenig, hoechst, staedel } from './riverside';
import { eisernerSteg, STEG } from './steg';

export interface Landmark {
  name: string;
  /** A place inside each building of the map that the model replaces. The first one decides which square of the city draws it. */
  stands: readonly Point[];
  /** Metres to the top, for the tests */
  height: number;
  build(kit: Kit, outlines: Outlines): Generator<void>;
}

const at = (...places: [number, number][]): Point[] => places.map(([x, z]) => ({ x, z }));

/** Places in metres of the city map (tools/coordinates.mjs) */
export const LANDMARKS: readonly Landmark[] = [
  { name: 'Römer', stands: at([1328, 906.5], [1328, 894.5], [1332, 882], [1341, 871.5], [1341, 864.6]), height: 30, build: roemer },
  { name: 'Ostzeile am Römerberg', stands: at([1403.5, 882.5], [1403.6, 887.7], [1405.5, 893.8], [1406.5, 901.5], [1407, 908.8], [1407.5, 914.8]), height: 22, *build(kit, outlines) {
    fountain(kit);
    yield* ostzeile(kit, outlines);
  } },
  { name: 'Alte Nikolaikirche', stands: at([1383, 949], [1392.7, 941]), height: 48, build: nikolai },
  { name: 'Kaiserdom', stands: at([1600, 870]), height: 48, build: dom },
  { name: 'Paulskirche', stands: at([1270, 812]), height: 55, build: paulskirche },
  { name: 'Alte Oper', stands: at([641, 275]), height: 39, build: oper },
  { name: 'Eschenheimer Turm', stands: at([1193.4, 172.9]), height: 47, build: eschenheimer },
  { name: 'Hauptwache', stands: at([1125, 557]), height: 14, build: hauptwache },
  { name: 'Katharinenkirche', stands: at([1174, 590]), height: 54, build: katharinen },
  { name: 'Hauptbahnhof', stands: at([0, 1300]), height: 38, build: hauptbahnhof },
  { name: 'Festhalle', stands: at([-869, 735]), height: 40, build: festhalle },
  { name: 'Großmarkthalle', stands: at([2860, 987]), height: 32, build: marketHall },
  { name: 'Dreikönigskirche', stands: at([1580, 1253]), height: 81, build: dreikoenig },
  { name: 'Städel', stands: at([775, 1705]), height: 30, build: staedel },
  { name: 'Höchster Schloss', stands: at([-8288, 2249]), height: 49, build: hoechst },
  { name: 'IG-Farben-Haus', stands: at([446, -800]), height: 35, build: igFarben },
  { name: 'Deutsche Bank Park', stands: at([-1258, 5551]), height: 32, build: stadium },
];

/** Known structures that stand on no building of the map. The square around the place draws them. */
export const STRUCTURES: readonly (Point & Pick<Landmark, 'name' | 'height'> & { build(kit: Kit): Generator<void> })[] = [
  { name: 'Eiserner Steg', x: STEG.x, z: STEG.z, height: 14.2, build: eisernerSteg },
];

/** Metres from the first corner of a building to the place that lies in it */
const FAR = 240;

/** The number of the landmark and of its building at this block. Nearly all blocks are far from all landmarks. */
function landmarkAt({ outline, tower }: Block): [number, number] | null {
  if (tower) return null;
  const [{ x, z }] = outline;
  for (const [n, { stands }] of LANDMARKS.entries()) {
    if (Math.abs(stands[0].x - x) > FAR || Math.abs(stands[0].z - z) > FAR) continue;
    const k = stands.findIndex((p) => isInside(p, outline));
    if (k >= 0) return [n, k];
  }
  return null;
}

/** Does a landmark stand here? Then the usual house must not be drawn. The walls for the car stay as they are on the map. */
export const replacesBlock = (town: Town, block: Block) => !!town.squares && !!landmarkAt(block);

/** The landmarks among these buildings, each with the ground plans of its parts */
export function landmarksOf(blocks: readonly Block[]) {
  const found = new Map<Landmark, (readonly Point[])[]>();
  for (const block of blocks) {
    const place = landmarkAt(block);
    if (!place) continue;
    const landmark = LANDMARKS[place[0]];
    if (!found.has(landmark)) found.set(landmark, []);
    found.get(landmark)![place[1]] = block.outline;
  }
  // All buildings of one landmark belong to the same square of the map.
  return [...found].filter(([{ stands }, outlines]) => stands.every((_, k) => outlines[k]));
}

/** Draws the landmarks whose buildings belong to this square, in small steps. */
export function* addLandmarks(scene: THREE.Object3D, part: Part): Generator<void> {
  if (!part.town.squares) return;
  const isHere = (p: Point) => !!part.square && part.town.squareAt(p).join('_') === part.town.squareAt({ x: part.square.x + 1, z: part.square.z + 1 }).join('_');
  const works = landmarksOf(part.blocks).map(([{ build }, outlines]) => (kit: Kit) => build(kit, outlines));
  works.push(...STRUCTURES.filter(isHere).map(({ build }) => build));
  for (const build of works) {
    const kit = new Kit();
    for (const _ of build(kit)) yield;
    for (const { layer, geometry } of kit.build()) {
      scene.add(merged([geometry], landmarkMaterial(layer), layer === 'stone' || layer === 'roof'));
      yield;
    }
  }
  for (const plaza of PLAZAS) {
    const [x, z] = plaza.line[0];
    if (!isHere({ x, z })) continue;
    scene.add(merged([plazaShape(plaza)], plazaMaterial(plaza.tint), false));
    yield;
  }
}

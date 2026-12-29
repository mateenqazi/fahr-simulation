import type { Point } from './geometry';

/** For each tree 7 values: decimetres from the tree before to the east and south, number in the register, place in `species`, height, width of the crown, thickness of the trunk */
export interface TreeFile { species: string[]; trees: (number | string | null)[] }
const VALUES = 7;
export interface SurveyTree extends Point {
  inventoryId: string; species: string; height: number | null; width: number | null; diameter: number | null;
}

export function isSurveyTree(p: Point): p is SurveyTree {
  return 'inventoryId' in p;
}

export function treeTiles(index: Record<string, number>, read: (name: string) => Promise<TreeFile>) {
  const tiles = new Map<string, Promise<Map<string, SurveyTree[]>>>();
  return async (key: string) => {
    const [i,j] = key.split('_').map(Number);
    const tile = 'trees' + Math.floor(i/5) + '_' + Math.floor(j/5);
    if (!index[tile]) return [];
    let job = tiles.get(tile);
    if (!job) {
      job = read('observations/' + tile).then(file => {
        const cells = new Map<string, SurveyTree[]>();
        let [east, south] = [0, 0];
        for (let k = 0; k < file.trees.length; k += VALUES) {
          const [dx, dz, inventoryId, kind, height, width, diameter] = file.trees.slice(k, k + VALUES) as [number, number, string, number, number | null, number | null, number | null];
          east += dx;
          south += dz;
          const [x, z] = [east / 10, south / 10];
          const cell = Math.floor(x/400) + '_' + Math.floor(z/400);
          if (!cells.has(cell)) cells.set(cell, []);
          cells.get(cell)!.push({ x,z,inventoryId,species: file.species[kind],height,width,diameter });
        }
        return cells;
      }).catch(() => { tiles.delete(tile); return new Map<string, SurveyTree[]>(); });
      if (tiles.size >= 12) tiles.delete(tiles.keys().next().value!);
      tiles.set(tile, job);
    }
    return (await job).get(key) ?? [];
  };
}

import type { Point } from './geometry';

export type TreeRow = [number, number, string, string, number | null, number | null, number | null];
export interface SurveyTree extends Point {
  inventoryId: string; species: string; height: number | null; width: number | null; diameter: number | null;
}

export function isSurveyTree(p: Point): p is SurveyTree {
  return 'inventoryId' in p;
}

export function treeTiles(index: Record<string, number>, read: (name: string) => Promise<TreeRow[]>) {
  const tiles = new Map<string, Promise<Map<string, SurveyTree[]>>>();
  return async (key: string) => {
    const [i,j] = key.split('_').map(Number);
    const tile = 'trees' + Math.floor(i/5) + '_' + Math.floor(j/5);
    if (!index[tile]) return [];
    let job = tiles.get(tile);
    if (!job) {
      job = read('observations/' + tile).then(rows => {
        const cells = new Map<string, SurveyTree[]>();
        for (const [x,z,inventoryId,species,height,width,diameter] of rows) {
          const cell = Math.floor(x/400) + '_' + Math.floor(z/400);
          if (!cells.has(cell)) cells.set(cell, []);
          cells.get(cell)!.push({ x,z,inventoryId,species,height,width,diameter });
        }
        return cells;
      }).catch(() => { tiles.delete(tile); return new Map<string, SurveyTree[]>(); });
      if (tiles.size >= 12) tiles.delete(tiles.keys().next().value!);
      tiles.set(tile, job);
    }
    return (await job).get(key) ?? [];
  };
}

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { approach, sites } from '../src/core/learning/risk';
import { applyCounts, countOn, demandFactor } from '../src/core/town/counts';
import { treeTiles } from '../src/core/town/inventory';
import { prepareSession } from '../src/core/session';
import { frankfurt } from './helpers/city';

const read = (file: string) => JSON.parse(readFileSync('public/maps/frankfurt/observations/' + file + '.json', 'utf8'));

it('checks every published junction and resolves the exact practice approach', () => {
  const town = frankfurt();
  const rows = sites(town,read('crashes'));
  expect(rows).toHaveLength(320);
  let usable = 0;
  for (const site of rows) {
    const r = site.history;
    expect([2021,2022,2023,2024,2025].reduce((n,y) => n + (r[y] ?? 0),0)).toBe(r.total);
    const session = approach(town,site);
    if (!session) continue;
    expect(prepareSession(town,session).start?.link.to.id).toBe(site.node.id);
    usable++;
  }
  expect(usable).toBe(rows.length);
});

it('bounds count weights and ignores stale road references', () => {
  const roads = frankfurt().network.roads;
  const rows = read('traffic');
  const first = roads[rows[0][0]];
  applyCounts(roads,[[first.id,'wrong',0,0,1,1000,'2021','unknown']]);
  expect(demandFactor(first)).toBe(1);
  applyCounts(roads,rows);
  expect(roads.filter(r => countOn(r))).toHaveLength(438);
  expect(roads.every(r => demandFactor(r)>=.65 && demandFactor(r)<=1.45)).toBe(true);
});

it('shares a negative-coordinate inventory tile and recovers from missing tiles', async () => {
  let calls = 0;
  const get = treeTiles({'trees-1_0':1},async () => {
    if (++calls === 1) throw Error('offline');
    return [[-1,5,'A','Tilia',12,7,30]];
  });
  expect(await get('-1_0')).toEqual([]);
  const [a,b] = await Promise.all([get('-1_0'),get('-2_0')]);
  expect(a[0]).toMatchObject({inventoryId:'A',diameter:30});
  expect(b).toEqual([]);
  expect(calls).toBe(2);
});

it('covers every streamed square with a real, correctly sized mask', () => {
  const tiles = read('cover');
  const keys = new Set(tiles.map(([i,j]: number[]) => i+'_'+j));
  for (const key of read('../streets').squares) {
    expect(keys.has(key.split('_').map((v:string) => Math.floor(Number(v)/10)).join('_'))).toBe(true);
  }
  for (const [i,j] of tiles) {
    const bytes = readFileSync('public/maps/frankfurt/observations/cover'+i+'_'+j+'.png');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect([view.getUint32(16),view.getUint32(20)]).toEqual([1600,1600]);
  }
});

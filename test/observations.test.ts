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
    return { species: ['Quercus','Tilia'], trees: [-12,50,'A',1,12,7,30, 2,-3,'B',0,null,5.5,null] };
  });
  expect(await get('-1_0')).toEqual([]);
  const [a,b] = await Promise.all([get('-1_0'),get('-2_0')]);
  expect(a[0]).toEqual({x:-1.2,z:5,inventoryId:'A',species:'Tilia',height:12,width:7,diameter:30});
  // Its place counts from the tree before.
  expect(a[1]).toEqual({x:-1,z:4.7,inventoryId:'B',species:'Quercus',height:null,width:5.5,diameter:null});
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
    const bytes = readFileSync('public/maps/frankfurt/observations/cover'+i+'_'+j+'.webp');
    // Lossless WebP: 14 bits each for width and height, less one
    expect(new TextDecoder('latin1').decode(bytes.subarray(12,16))).toBe('VP8L');
    const size = new DataView(bytes.buffer, bytes.byteOffset + 21, 4).getUint32(0, true);
    expect([(size & 0x3fff) + 1, ((size >> 14) & 0x3fff) + 1]).toEqual([1600,1600]);
  }
});

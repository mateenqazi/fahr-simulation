import { locale, t } from '../i18n';
import { PRACTICE } from './practice';
import { fileOfMap, houseOf, streetOf } from './addresses';
import { createCity, PRACTICE_TOWN, type CityFiles, type Town } from '../core/town';

import { treeTiles } from '../core/town/inventory';
import { applyCounts, type CountRow } from '../core/town/counts';
import { Timetable, type TimetableFile } from '../core/transit/timetable';

const read = fileOfMap;
/** Files with rules of the road, and what is not there without them */
const RULES: Record<string, string> = { fords: 'crossings with lights', roads: 'surfaces and parking rules', buslanes: 'bus lanes' };
const lost: string[] = [];
/** What only makes the town richer: without such a file, the drive still begins. A short break in the connection is no reason to do without it. */
const extra = <T>(name: string) => read<T>(name).catch(() => read<T>(name)).catch(() => {
  if (RULES[name]) lost.push(RULES[name]);
  return undefined;
});
/** One sentence about rules that this drive does not know; empty when all are there */
export const lostRules = () => (lost.length ? t('Part of the map could not be loaded, so this drive has no {list}: reload the page to try again.', { list: new Intl.ListFormat(locale(), { type: 'disjunction' }).format(lost.map((l) => t(l))) }) : '');

/** The districts of Frankfurt in which a drive can begin */
export const loadDistricts = () => read<string[]>('districts');


/** Loads a town only when it is needed. `place` is a district of Frankfurt, or the practice town. In Frankfurt, one can begin in any `street`, or at a house with its number. */
export async function loadTown(place: string, street = ''): Promise<Town> {
  if (place === PRACTICE) return PRACTICE_TOWN;
  lost.length = 0;
  const cover = extra<[number, number][]>('observations/cover');
  const inventory = extra<Record<string, number>>('observations/inventory');
  const counts = extra<CountRow[]>('observations/traffic');
  const transit = extra<TimetableFile>('observations/transit');
  const wanted = houseOf(street);
  const [streets, land, places, details, life, houses, fords, roads, buslanes, access, names, objects, terrain] = await Promise.all([read<CityFiles['streets']>('streets'), read<CityFiles['land']>('land'), extra<CityFiles['places']>('places'), extra<CityFiles['details']>('details'), extra<CityFiles['life']>('life'), extra<CityFiles['houses']>('houses'), extra<CityFiles['fords']>('fords'), extra<CityFiles['roads']>('roads'), extra<CityFiles['buslanes']>('buslanes'), extra<CityFiles['access']>('access'), extra<CityFiles['names']>('names'), extra<CityFiles['objects']>('objects'), extra<CityFiles['terrain']>('terrain')]);
  // It is null for a street alone, and also when the list of the houses cannot be loaded.
  const house = await wanted;
  const town = createCity({ streets, land, places, details, life, houses, fords, roads, buslanes, access, names, objects, terrain, inventory: treeTiles(await inventory ?? {}, read), square: read }, place, streetOf(street), house);
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('terrain')) {
    town.profiles = await extra<Town['profiles']>('profiles') ?? undefined;
  }
  town.cover = await cover ?? [];
  applyCounts(town.network.roads, await counts ?? []);
  const times = await transit;
  // Lines of another map would run on other streets.
  if (times?.roads === town.network.roads.length) town.timetable = new Timetable(times, town);
  await town.loadAround(town.start, 720);
  return town;
}

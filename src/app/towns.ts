import { fileOfMap, houseOf, streetOf } from './addresses';
import { createCity, PRACTICE_TOWN, type CityFiles, type Town } from '../core/town';

const read = fileOfMap;
/** What only makes the town richer: without such a file, the drive still begins. */
const extra = <T>(name: string) => read<T>(name).catch(() => undefined);

/** The districts of Frankfurt in which a drive can begin */
export const loadDistricts = () => read<string[]>('districts');

export const PRACTICE = 'practice';

/** Loads a town only when it is needed. `place` is a district of Frankfurt, or the practice town. In Frankfurt, one can begin in any `street`, or at a house with its number. */
export async function loadTown(place: string, street = ''): Promise<Town> {
  if (place === PRACTICE) return PRACTICE_TOWN;
  const wanted = houseOf(street);
  const [streets, land, places, details, life, houses, fords, roads, buslanes] = await Promise.all([read<CityFiles['streets']>('streets'), read<CityFiles['land']>('land'), extra<CityFiles['places']>('places'), extra<CityFiles['details']>('details'), extra<CityFiles['life']>('life'), extra<CityFiles['houses']>('houses'), extra<CityFiles['fords']>('fords'), extra<CityFiles['roads']>('roads'), extra<CityFiles['buslanes']>('buslanes')]);
  // It is null for a street alone, and also when the list of the houses cannot be loaded.
  const house = await wanted;
  const town = createCity({ streets, land, places, details, life, houses, fords, roads, buslanes, square: read }, place, streetOf(street), house);
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('terrain')) {
    town.profiles = await read('profiles');
  }
  await town.loadAround(town.start, 720);
  return town;
}

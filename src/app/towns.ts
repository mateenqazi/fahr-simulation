import { createCity, PRACTICE_TOWN, type CityFiles, type Town } from '../core/town';

const FOLDER = `${import.meta.env.BASE_URL}maps/frankfurt/`;

async function read<T>(name: string): Promise<T> {
  const answer = await fetch(`${FOLDER}${name}.json`);
  if (!answer.ok) throw new Error(`The map file ${name} is missing`);
  return answer.json() as Promise<T>;
}

/** The districts of Frankfurt in which a drive can begin */
export const loadDistricts = () => read<string[]>('districts');

export const PRACTICE = 'practice';

/** Loads a town only when it is needed. `place` is a district of Frankfurt, or the practice town. In Frankfurt, one can begin in any `street`. */
export async function loadTown(place: string, street = ''): Promise<Town> {
  if (place === PRACTICE) return PRACTICE_TOWN;
  const [streets, land, places, details, life] = await Promise.all([read<CityFiles['streets']>('streets'), read<CityFiles['land']>('land'), read<CityFiles['places']>('places'), read<CityFiles['details']>('details'), read<CityFiles['life']>('life')]);
  const town = createCity({ streets, land, places, details, life, square: read }, place, street);
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('terrain')) {
    town.profiles = await read('profiles');
  }
  await town.loadAround(town.start, 720);
  return town;
}

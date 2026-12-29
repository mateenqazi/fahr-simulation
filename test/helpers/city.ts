import { readFileSync } from 'node:fs';
import { createCity, type CityFiles, type Town } from '../../src/core/town';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));

let files: CityFiles | undefined;
/** The whole city of Frankfurt; the drive begins in this district. */
export function frankfurt(district = 'Westend Süd'): Town {
  files ??= { streets: read('streets'), land: read('land'), roads: read('roads'), fords: read('fords'), buslanes: read('buslanes'), access: read('access'), names: read('names'), objects: read('objects'), terrain: read('terrain'), square: async (key) => read(key) };
  return createCity(files, district);
}

/** The same with the platforms, tracks, shops and bus stops that the game loads, too */
export function fullFrankfurt(district = 'Innenstadt'): Town {
  frankfurt();
  return createCity({ ...files!, details: read('details'), life: read('life') }, district);
}

export const DISTRICTS: string[] = read('districts');

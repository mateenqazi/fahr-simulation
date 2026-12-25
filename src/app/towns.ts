import type { Town } from '../core/town';

export type Place = 'frankfurt' | 'practice';

/** Loads a town only when it is needed: the map of Frankfurt is large. */
export async function loadTown(place: Place): Promise<Town> {
  if (place === 'practice') return (await import('../core/town/practiceTown')).PRACTICE_TOWN;
  return (await import('../core/town/frankfurt')).FRANKFURT;
}

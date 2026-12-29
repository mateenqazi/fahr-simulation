import { districtName, FIRST_PLACE } from '../core/town/districtNames';

/** The place that is not in Frankfurt. It stands alone, so that the first page needs nothing of the map. */
export const PRACTICE = 'practice';

/** What the loading page shows before the program with the settings is there */
export function lastPlace(): { place: string; street: string; daytime: 'day' | 'morning' | 'noon' | 'evening' | 'night' } {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(localStorage.getItem('fahrsimulation') ?? '{}') ?? {};
  } catch { /* The usual place */ }
  const text = (key: string) => (typeof saved[key] === 'string' ? (saved[key] as string) : '');
  const times = ['morning', 'noon', 'evening', 'night'] as const;
  return { place: text('place') ? districtName(text('place')) : FIRST_PLACE, street: text('street'), daytime: times.find((d) => d === saved.daytime) ?? 'day' };
}
